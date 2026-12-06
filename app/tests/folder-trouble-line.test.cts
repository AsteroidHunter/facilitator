// The line on a project whose folder the board cannot find (card-logic.js: folderTroubleLine,
// showFolderTrouble, folderTroublePost, folderTroubleFind), the same on the board and the phone:
// its four sentences, the buttons each offers, the question for a folder that is not the one the
// project had, and what each answer of POST /project-folder says. Loaded in a sandbox with DOM
// stubs and a stand-in fetch and folder picker, so it runs under node without a browser.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const vm: typeof import("node:vm") = require("node:vm");

const SRC: string = require("node:path").resolve(__dirname, "..", "card-logic.js");
const noop = () => {};

interface FakeEl {
  tagName: string;
  id: string;
  className: string;
  textContent: string;
  hidden: boolean;
  type: string;
  dataset: Record<string, string>;
  children: FakeEl[];
  attributes: Record<string, string>;
  clicks: Array<() => void>;
  parentNode: FakeEl | null;
  offsetHeight: number;
  classList: { add(name: string): void; remove(name: string): void; contains(name: string): boolean };
  style: { props: Record<string, string>; setProperty(name: string, value: string): void };
  appendChild(child: FakeEl): FakeEl;
  setAttribute(name: string, value: string): void;
  addEventListener(kind: string, act: () => void): void;
  click(): void;
}
const el = (tag?: string): FakeEl => {
  const node: FakeEl = {
    tagName: String(tag || "div").toUpperCase(), id: "", className: "", textContent: "", hidden: false, type: "",
    dataset: {}, children: [], attributes: {}, clicks: [], parentNode: null, offsetHeight: 64,
    classList: (() => { const names = new Set<string>();
      return { add: (n: string) => { names.add(n); }, remove: (n: string) => { names.delete(n); }, contains: (n: string) => names.has(n) }; })(),
    style: { props: {}, setProperty(name, value) { node.style.props[name] = value; } },
    // as in a page, a node put somewhere else leaves where it was
    appendChild(child) {
      if (child.parentNode) child.parentNode.children.splice(child.parentNode.children.indexOf(child), 1);
      child.parentNode = node; node.children.push(child); return child;
    },
    setAttribute(name, value) { node.attributes[name] = String(value); },
    addEventListener(kind, act) { if (kind === "click") node.clicks.push(act); },
    click() { for (const act of node.clicks) act(); },
  };
  // as in a page, writing a node's text takes its children away
  let text = "";
  Object.defineProperty(node, "textContent", {
    get: () => text,
    set: (value: string) => { text = String(value); node.children.length = 0; },
  });
  return node;
};
const body = el("body");
const found = (id: string, from: FakeEl = body): FakeEl | null => {
  if (from.id === id) return from;
  for (const child of from.children){ const hit = found(id, child); if (hit) return hit; }
  return null;
};

const sent: Array<{ url: string; body: string }> = [];
let answer: { ok: boolean; status: number; json: unknown } = { ok: true, status: 200, json: { ok: true } };
let opened: Record<string, unknown> | null = null;
let chosen: { path: string } | null = { path: "/Users/robin/work/Seed stacks" };
// the trust question the page asks about a project's folder (FolderPicker.ask, through trustHold)
const asked: Array<{ folder: { path: string }; opts: Record<string, unknown> }> = [];
const sandbox: Record<string, unknown> = {
  document: { createElement: el, getElementById: (id: string) => id === "fpsheet" ? { sheet: {} } : found(id),
    querySelector: () => null, querySelectorAll: () => [], addEventListener: noop, body },
  setInterval: noop, setTimeout: noop, clearInterval: noop, clearTimeout: noop,
  requestAnimationFrame: noop, console, localStorage: { getItem: () => null, setItem: noop },
  navigator: {}, location: {},
  fetch: async (url: string, init: { body: string }) => {
    sent.push({ url, body: init.body });
    return { ok: answer.ok, status: answer.status, json: async () => answer.json };
  },
  FolderPicker: { open: async (opts: Record<string, unknown>) => { opened = opts; return chosen; },
    ask: async (folder: { path: string }, opts: Record<string, unknown>) => { asked.push({ folder, opts }); return true; } },
};
sandbox.window = sandbox; sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(SRC, "utf8"), sandbox);
const run = <T,>(code: string): T => vm.runInContext(code, sandbox) as T;
const { folderTroubleLine, showFolderTrouble, folderTroublePost, folderTroubleFind, folderParent } = sandbox as unknown as {
  folderTroubleLine(state: unknown, lane: string): { kind: string; text: string; use: boolean } | null;
  showFolderTrouble(state: unknown, lane: string, host: unknown): void;
  folderTroublePost(lane: string, path: string, confirm: boolean, host: unknown): Promise<void>;
  folderTroubleFind(lane: string, host: unknown): Promise<void>;
  folderParent(path: string): string;
};

const STATE = {
  boxes: [],
  pwds: { seeds: "/Users/robin/work/seeds", orchard: "/Users/robin/work/orchard" },
  folderTrouble: {
    gone: { kind: "gone", was: "~/Code/seedlibrary" },
    replaced: { kind: "replaced", was: "~/Code/seedlibrary" },
    renamed: { kind: "unsure", was: "~/Code/seedlibrary", now: "~/Code/orchard" },
    many: { kind: "unsure", was: "~/Code/seedlibrary" },
  },
};

test("the four lines are the words the plan gives, and Use it is offered only when another folder is at the old path", () => {
  assert.deepEqual({ ...folderTroubleLine(STATE, "gone")! },
    { kind: "gone", text: "Can't find this project's folder. It was ~/Code/seedlibrary.", use: false });
  assert.deepEqual({ ...folderTroubleLine(STATE, "replaced")! },
    { kind: "replaced", text: "~/Code/seedlibrary is a different folder now.", use: true });
  assert.deepEqual({ ...folderTroubleLine(STATE, "renamed")! },
    { kind: "unsure", text: "This project's folder was renamed to ~/Code/orchard, which can't be used for it.", use: false });
  assert.deepEqual({ ...folderTroubleLine(STATE, "many")! },
    { kind: "unsure", text: "This project's folder may have been renamed, but more than one folder could be it.", use: false });
});

test("a project whose folder is not in question, and a page with no reading, have no line", () => {
  assert.equal(folderTroubleLine(STATE, "seeds"), null);
  assert.equal(folderTroubleLine({ boxes: [] }, "gone"), null);
  assert.equal(folderTroubleLine(null, "gone"), null);
  assert.equal(folderTroubleLine({ boxes: [], folderTrouble: {} }, "gone"), null);
});

test("an unknown kind reads as a folder that cannot be found", () => {
  const line = folderTroubleLine({ boxes: [], folderTrouble: { x: { kind: "odd", was: "~/x" } } }, "x")!;
  assert.equal(line.text, "Can't find this project's folder. It was ~/x.");
});

test("the folder a path is in is the one the picker opens on", () => {
  assert.equal(folderParent("~/Code/seedlibrary"), "~/Code");
  assert.equal(folderParent("/Users/robin/work/app"), "/Users/robin/work");
  assert.equal(folderParent("~/app"), "~");
  assert.equal(folderParent("app"), "");
  assert.equal(folderParent("/app"), "");
});

const said: string[] = [];
let polled = 0;
let state: unknown = STATE;
const host = {
  state: () => state,
  say: (words: string) => { said.push(words); },
  poll: async () => { polled++; },
  picker: () => ({ kind: "panel", back: "the pill" }),
};
const note = (): FakeEl => found("foldernote")!;
const buttons = (): string[] => note().children[1].children.map(b => b.textContent);
const words = (): string => note().children[0].textContent;

test("the line is drawn once over the project with its buttons: Find folder, and Use it where it is offered", () => {
  showFolderTrouble(STATE, "gone", host);
  assert.equal(note().hidden, false);
  assert.equal(note().attributes.role, "status");
  assert.equal(words(), "Can't find this project's folder. It was ~/Code/seedlibrary.");
  assert.deepEqual(buttons(), ["Find folder"]);
  showFolderTrouble(STATE, "replaced", host);
  assert.equal(words(), "~/Code/seedlibrary is a different folder now.");
  assert.deepEqual(buttons(), ["Use it", "Find folder"]);
  showFolderTrouble(STATE, "many", host);
  assert.deepEqual(buttons(), ["Find folder"]);
  assert.equal(body.children.filter(c => c.id === "foldernote").length, 1, "one line, written again");
});

test("the line stands where the page puts it, and the card's title and what is under it move down by its height", () => {
  // the Mac puts it in its card, under the card's top bar; the phone over the card, under the bar. Either way
  // the body says the line is up and how tall it is, so the page moves the card's words below it and the line
  // covers no button of the bar and no title
  const card = body.appendChild(el("main"));
  const placed = { ...host, place: () => card };
  showFolderTrouble(STATE, "gone", placed);
  assert.equal(note().parentNode, card);
  assert.equal(body.classList.contains("foldertrouble"), true);
  assert.equal(body.style.props["--fn-h"], "64px");
  assert.equal(body.children.filter(c => c.id === "foldernote").length, 0, "moved, not copied");
  // a page that names no place has it on the body
  showFolderTrouble(STATE, "gone", host);
  assert.equal(note().parentNode, body);
  showFolderTrouble(STATE, "seeds", host);
  assert.equal(body.classList.contains("foldertrouble"), false, "the words go back up with the line");
});

test("each page moves its card's title down by the line's height while it is up, and the Mac's line stands in its card", () => {
  const root: string = require("node:path").resolve(__dirname, "..");
  const mac: string = fs.readFileSync(require("node:path").join(root, "index.html"), "utf8");
  const phone: string = fs.readFileSync(require("node:path").join(root, "m.html"), "utf8");
  assert.match(mac, /body\.focus\.foldertrouble:not\(\.home\) main \.box\.sel \.head\{margin-top:calc\(var\(--fn-h\) \+ 10px\)\}/);
  assert.match(mac, /#foldernote\{\s*position:absolute; top:calc\(var\(--cardbar-h\) \+ 1px\)/, "the Mac's line stands under the card's bar");
  assert.match(mac, /place: \(\) => document\.querySelector\("main"\)/, "the Mac puts the line in its card");
  assert.match(phone, /body\.foldertrouble:not\(\.home\) #cards \.box \.head\{margin-top:calc\(var\(--fn-h\) \+ 10px\)\}/);
});

test("a reading that says the same does not draw the buttons again, so one under the pointer stays", () => {
  showFolderTrouble(STATE, "gone", host);
  const before = note().children[1].children[0];
  showFolderTrouble({ ...STATE }, "gone", host);
  assert.equal(note().children[1].children[0], before);
});

test("the line goes when the folder is not in question, or the open project is another", () => {
  showFolderTrouble(STATE, "gone", host);
  assert.equal(note().hidden, false);
  showFolderTrouble(STATE, "seeds", host);
  assert.equal(note().hidden, true);
  showFolderTrouble(STATE, "gone", host);
  assert.equal(note().hidden, false);
  showFolderTrouble({ boxes: [], folderTrouble: {} }, "gone", host);
  assert.equal(note().hidden, true);
});

test("Use it on a folder another folder stands in posts the old path with confirm", async () => {
  sent.length = 0; polled = 0;
  answer = { ok: true, status: 200, json: { ok: true } };
  showFolderTrouble(STATE, "replaced", host);
  note().children[1].children[0].click();
  await new Promise(r => setImmediate(r));
  assert.deepEqual(sent, [{ url: "/project-folder?project=replaced&confirm=1", body: "~/Code/seedlibrary" }]);
  assert.equal(polled, 1, "the board is read again, and the line goes with the trouble");
});

test("Find folder opens the picker on the folder the project was in, asks no trust question, and posts the folder chosen", async () => {
  sent.length = 0; opened = null; polled = 0;
  answer = { ok: true, status: 200, json: { ok: true } };
  await folderTroubleFind("gone", host);
  assert.equal(opened!.kind, "panel");
  assert.equal(opened!.back, "the pill");
  assert.equal(opened!.start, "~/Code");
  assert.equal(opened!.skipTrust, true);
  assert.deepEqual(sent, [{ url: "/project-folder?project=gone", body: "/Users/robin/work/Seed stacks" }]);
  assert.equal(polled, 1);
});

test("a picker closed with no choice posts nothing", async () => {
  sent.length = 0;
  chosen = null;
  await folderTroubleFind("gone", host);
  assert.deepEqual(sent, []);
  chosen = { path: "/Users/robin/work/Seed stacks" };
});

test("a different folder is asked about, and Use it posts it with confirm, Cancel puts the line back", async () => {
  sent.length = 0; said.length = 0; polled = 0;
  answer = { ok: false, status: 409, json: { error: "different folder" } };
  await folderTroubleFind("gone", host);
  assert.deepEqual(said, []);
  assert.equal(polled, 0);
  assert.equal(words(), "This isn't the folder this project had. Use it anyway?");
  assert.deepEqual(buttons(), ["Use it", "Cancel"]);
  // Cancel: the line of the trouble comes back, and nothing is posted
  note().children[1].children[1].click();
  assert.equal(words(), "Can't find this project's folder. It was ~/Code/seedlibrary.");
  assert.equal(sent.length, 1);
  // asked again, and said yes to
  await folderTroubleFind("gone", host);
  sent.length = 0;
  answer = { ok: true, status: 200, json: { ok: true } };
  note().children[1].children[0].click();
  await new Promise(r => setImmediate(r));
  assert.deepEqual(sent, [{ url: "/project-folder?project=gone&confirm=1", body: "/Users/robin/work/Seed stacks" }]);
  assert.equal(run("folderAsk"), null);
  assert.equal(polled, 1);
});

test("the question goes when the project is left or is well again", async () => {
  answer = { ok: false, status: 409, json: { error: "different folder" } };
  await folderTroubleFind("gone", host);
  assert.equal(words(), "This isn't the folder this project had. Use it anyway?");
  showFolderTrouble(STATE, "seeds", host);
  assert.equal(run("folderAsk"), null);
  showFolderTrouble(STATE, "gone", host);
  assert.equal(words(), "Can't find this project's folder. It was ~/Code/seedlibrary.");
});

test("another project's folder is named in plain words, and nothing else is posted again", async () => {
  said.length = 0;
  state = { ...STATE, pwds: { ...STATE.pwds } };
  answer = { ok: false, status: 409, json: { error: "that folder is already a project", project: "orchard" } };
  await folderTroublePost("gone", "/Users/robin/work/orchard", false, host);
  assert.deepEqual(said, ["That folder is already the project orchard."]);
});

test("a folder outside home, a board that cannot be reached and any other refusal are each said", async () => {
  said.length = 0;
  answer = { ok: false, status: 400, json: { error: "body must be a folder under home" } };
  await folderTroublePost("gone", "/etc", false, host);
  answer = { ok: false, status: 500, json: null };
  await folderTroublePost("gone", "/x", false, host);
  const real = sandbox.fetch;
  sandbox.fetch = async () => { throw new Error("offline"); };
  await folderTroublePost("gone", "/x", false, host);
  sandbox.fetch = real;
  assert.deepEqual(said, ["That folder is outside your home folder.", "Could not use that folder.", "Could not reach the board."]);
});

test("a folder the phone is refused because its own settings run commands is said in the board's own words", async () => {
  // the board refuses (403) a folder the phone adds, trusts or points a project at when settings in it run a command
  // on their own (server.py, FOLDER_COMMANDS_REFUSAL); the picker shows these words for /project and /trust alike
  const words = "that folder runs commands, so add it on the Mac";
  said.length = 0;
  answer = { ok: false, status: 403, json: { error: words } };
  await folderTroublePost("gone", "/Users/person/hooked", false, host);
  assert.deepEqual(said, ["That folder runs commands, so add it on the Mac."]);
  assert.equal(run(`projectRefusal({ error: ${JSON.stringify(words)} })`), words);
  assert.equal(run(`folderRefusal({ error: ${JSON.stringify(words)} }, null, { machine: "this", path: "/x" })`), words);
  assert.equal(run('projectRefusal({ error: "something else" })'), "could not create that project");
  assert.equal(run('projectRefusal({ error: "body must be a folder under home" })'), "that folder is outside your home folder");
  // a 403 that is not that one is still the plain failure
  said.length = 0;
  answer = { ok: false, status: 403, json: { error: "origin refused" } };
  await folderTroublePost("gone", "/x", false, host);
  assert.deepEqual(said, ["Could not use that folder."]);
});

test("a folder the project takes is asked about at once, even where this page was told its old folder was trusted", async () => {
  // the board drops its trust of the old folder when the project takes another, and starts no agent in a
  // folder it does not trust; the page had the project as trusted from its opening, so without asking
  // again the project's cards would wait with nothing on screen saying why
  asked.length = 0; sent.length = 0;
  run('trustedProjects.add("gone")');
  state = { ...STATE, pwds: { ...STATE.pwds, gone: "/Users/robin/work/Seed stacks" } };
  answer = { ok: true, status: 200, json: { ok: true } };
  await folderTroublePost("gone", "/Users/robin/work/Seed stacks", true, host);
  await new Promise(r => setImmediate(r));
  assert.deepEqual(asked.map(a => a.folder.path), ["/Users/robin/work/Seed stacks"]);
  assert.deepEqual(asked[0].opts, { kind: "panel", back: "the pill" }, "asked where the page's picker stands");
  state = STATE;
});

test("on the phone a refusal's words come as a small notice at the bottom, and take no place the line stands in", () => {
  // the words of a refusal (toastNote) are a small notice (showNotice, card-logic.js) that rises over the row of
  // buttons, so nothing stands in the line's place under the card's bar and the line never has to step aside
  const html: string = fs.readFileSync(require("node:path").resolve(__dirname, "..", "m.html"), "utf8");
  assert.doesNotMatch(html, /diagnostictoast/, "no toast stands under the card's bar");
  assert.match(html, /say: words => toastNote\(words\)/, "the refusal's words still go to the phone's line for the person");
  assert.match(html, /function toastNote\(text, report = null\)\{\n  showNotice\(text, \{ report, source: "toast" \}\);/);
});

test("a project that is no longer in question reads the board again and says nothing", async () => {
  said.length = 0; polled = 0;
  answer = { ok: false, status: 409, json: { error: "this project's folder is not in question" } };
  await folderTroublePost("gone", "/x", true, host);
  assert.deepEqual(said, []);
  assert.equal(polled, 1);
});

test("the board's page and the phone's both draw the line on a reading and style it, and the pages carry no other copy of it", () => {
  const root: string = require("node:path").resolve(__dirname, "..");
  for (const page of ["index.html", "m.html"]){
    const html: string = fs.readFileSync(require("node:path").join(root, page), "utf8");
    assert.match(html, /showFolderTrouble\(state, activeProject!?, folderHost\(\)\);/, page + " does not draw the line");
    assert.match(html, /#foldernote\{/, page + " has no rule for the line");
    assert.match(html, /#foldernote \.fnbtns\{/, page + " has no rule for its buttons");
    assert.match(html, /body\.home #foldernote/, page + " shows the line on the home page");
    assert.equal((html.match(/function folderHost\(\)/g) || []).length, 1, page);
    // the sentences are the shared code's alone
    assert.doesNotMatch(html, /Can't find this project's folder/, page);
  }
});
