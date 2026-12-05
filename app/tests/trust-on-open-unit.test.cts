// A project's board opened whose folder the board does not trust yet (a page
// that opened the old picker before a restart added it, or an agent through
// /project): card-logic.js holds the opening until the picker's own folder
// trust question is answered. Yes records the folder and the board opens as
// usual; No, the cross or Escape opens nothing and the question comes again
// next time; a trusted project opens with no question. No browser starts: the
// question is the picker's own Picker, drawn as markup, over a made-up server.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const vm: typeof import("node:vm") = require("node:vm");
const ROOT = path.resolve(__dirname, "..");
const FP: FolderPickerTestApi = require(path.join(ROOT, "folder-picker.js"));

const state: any = {
  pwds: { garden: "/Users/robin/projects/garden", notes: "/Users/robin/notes", far: "/home/robin/far", draft: "" },
  projects: [{ id: "far", server: "lab" }],
};

// the board's /trust over made-up folders: those named are untrusted until a yes is posted
function world(untrusted: string[]){
  const posted: string[] = [], got: string[] = [], boxes: string[] = [];
  const board = async (url: string, init?: RequestInit) => {
    const u = new URL(url, "http://board");
    assert.equal(u.pathname, "/trust");
    if (init && init.method === "POST"){ posted.push(String(init.body) + (u.search ? " " + u.search : "")); return { ok: true, status: 200, json: { ok: true, path: String(init.body) } }; }
    const p = u.searchParams.get("path")!;
    got.push(p + (u.searchParams.get("machine") ? " on " + u.searchParams.get("machine") : ""));
    return { ok: true, status: 200, json: { path: p, trusted: posted.some(x => x.startsWith(p)) || !untrusted.includes(p) } };
  };
  let answer = "yes";
  // FolderPicker.ask as folder-picker.js makes it: the board is asked, and the
  // question is drawn only for a folder it does not trust
  const picker = {
    ask: async (folder: ChosenFolder, opts: FolderPickerOptions) => {
      const p = new FP.Picker(opts, { ask: board, store: null }) as any;
      const known = await p.trusted(folder);
      if (!known || typeof known === "string" || known.trusted) return true;
      p.trust = { folder, path: known.path, sending: false, focused: false };
      boxes.push(p.drawPanel());
      return answer === "yes" ? !!await p.acceptTrust() : false;
    },
  };
  const sandbox: any = {
    console, Date, setTimeout, clearTimeout, setInterval, clearInterval,
    document: { getElementById: (id: string) => id === "fpsheet" ? { sheet: {} } : null },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    AbortSignal: { timeout: () => undefined },
    CardMarkdown: { render: (t: string) => String(t || "") },
    fetch: () => Promise.resolve({ ok: true, status: 200, json: async () => ({}) }),
    FolderPicker: picker,
  };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, "card-logic.js"), "utf8"), sandbox, { filename: "card-logic.js" });
  const hold = (ow: string, go: () => void, no?: () => void) =>
    new Promise<boolean>(res => {
      const held = sandbox.trustHold(state, ow, () => { go(); res(true); }, () => { if (no) no(); res(false); }, { kind: "panel" });
      if (!held) res(held);
    });
  return { hold, sandbox, posted, got, boxes, say: (a: string) => { answer = a; } };
}

test("a project whose folder is untrusted shows the box first, with its folder", async () => {
  const w = world(["/Users/robin/projects/garden"]);
  let opened = 0;
  const held = w.sandbox.trustHold(state, "garden", () => opened++, null, { kind: "panel" });
  assert.equal(held, true, "the board opened without waiting");
  assert.equal(opened, 0);
  await new Promise(r => setTimeout(r, 20));
  assert.equal(w.boxes.length, 1);
  const text = w.boxes[0].replace(/<[^>]+>/g, " ").replace(/&#39;/g, "'").replace(/\s+/g, " ");
  assert.match(text, /Accessing workspace:/);
  assert.match(text, /\/Users\/robin\/projects\/garden/);
  assert.match(text, /Facilitator will be able to read, edit and run files here\./);
  assert.doesNotMatch(text, /Quick safety check|Security guide/);
  assert.match(text, /No, exit/);
  assert.match(text, /Yes, I trust this folder/);
});

test("Yes records the folder and the board opens as usual, with no second question", async () => {
  const w = world(["/Users/robin/projects/garden"]);
  let opened = 0;
  assert.equal(await w.hold("garden", () => opened++), true);
  assert.equal(opened, 1);
  assert.deepEqual(w.posted, ["/Users/robin/projects/garden"]);
  assert.equal(w.boxes.length, 1);
  // opened again: trusted, the board is not even asked
  assert.equal(w.sandbox.trustHold(state, "garden", () => {}, null, {}), false);
  assert.equal(w.got.length, 1);
});

test("No opens nothing, records nothing, and the box shows again next time", async () => {
  const w = world(["/Users/robin/projects/garden"]);
  w.say("no");
  let opened = 0, left = 0;
  assert.equal(await w.hold("garden", () => opened++, () => left++), false);
  assert.equal(opened, 0);
  assert.equal(left, 1, "the page was not sent back");
  assert.deepEqual(w.posted, []);
  await w.hold("garden", () => opened++, () => left++);
  assert.equal(w.boxes.length, 2, "the question did not come again");
  assert.equal(left, 2);
});

test("a trusted project opens with no box", async () => {
  const w = world([]);
  let opened = 0;
  assert.equal(await w.hold("notes", () => opened++), true);
  assert.equal(opened, 1);
  assert.equal(w.boxes.length, 0);
  assert.deepEqual(w.posted, []);
});

test("a project whose folder the reading names as trusted opens at once, and the board is not asked", async () => {
  const w = world(["/Users/robin/projects/garden"]);
  // the board's reading names the lanes whose folder its record trusts (trustedLanes)
  const read = { ...state, trustedLanes: ["notes"] };
  let opened = 0;
  assert.equal(w.sandbox.trustHold(read, "notes", () => opened++, null, {}), false, "the opening waited on the board");
  await new Promise(r => setTimeout(r, 20));
  assert.deepEqual(w.got, [], "the board was asked about a folder its reading names as trusted");
  assert.equal(opened, 0, "the caller opens the board itself when nothing is held");
  // a folder the reading does not name is asked about as before, and its box shows
  assert.equal(w.sandbox.trustHold(read, "garden", () => opened++, null, {}), true);
  await new Promise(r => setTimeout(r, 20));
  assert.deepEqual(w.got, ["/Users/robin/projects/garden"]);
  assert.equal(w.boxes.length, 1);
  // a reading from a board that does not name them asks as it always did
  assert.equal(w.sandbox.trustHold(state, "notes", () => opened++, null, {}), true);
  await new Promise(r => setTimeout(r, 20));
  assert.equal(w.got.at(-1), "/Users/robin/notes");
});

test("a server's project is asked with its machine, and a lane with no folder is never asked", async () => {
  const w = world(["/home/robin/far"]);
  w.say("no");
  assert.equal(await w.hold("far", () => {}, () => {}), false);
  assert.deepEqual(w.got, ["/home/robin/far on lab"]);
  assert.equal(w.sandbox.trustHold(state, "draft", () => {}, null, {}), false);
  assert.equal(w.sandbox.trustHold(state, "nothere", () => {}, null, {}), false);
});

test("the picker answers the question for the board's own pages", () => {
  assert.equal(typeof FP.ask, "function");
  const code = fs.readFileSync(path.join(ROOT, "folder-picker.js"), "utf8");
  assert.match(code, /return \{ open, ask, key,/);
});
