// The board's folder picker (folder-picker.js) with one of the person's servers
// beside this Mac, without a page: a server under Machines opens at its home,
// listed there through /dirs with its machine named, and ready when the picker
// opened; a folder chosen on it names that machine; a new folder is made there;
// the listings kept for this Mac are not used for the server's columns; a
// switch puts the other machine on show at once, never the old machine's
// folders under the new name, and each machine keeps its own place; an offline
// server is not asked for folders and says so; a server that cannot be listed
// says why in place of folders; where the picker was left is where it opens
// next; and a folder on a server the board does not trust is asked about, its
// yes naming the server.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { test }: typeof import("node:test") = require("node:test");
const path: typeof import("node:path") = require("node:path");
const FP: FolderPickerTestApi = require(path.join(path.resolve(__dirname, ".."), "folder-picker.js"));

const MAC = "/Users/robin", LAB = "/home/robin";
const TREES: Record<string, Record<string, string[]>> = {
  this: { [MAC]: ["notes"], [MAC + "/notes"]: [] },
  farm: { [LAB]: ["jobs"], [LAB + "/jobs"]: [] },
  lab: { [LAB]: ["jobs", "notes"], [LAB + "/jobs"]: ["nightly"], [LAB + "/jobs/nightly"]: [], [LAB + "/notes"]: [] },
};
const MACHINES = [
  { id: "this", name: "This Mac", kind: "computer", online: true, top: MAC, home: MAC, sep: "/",
    places: [{ id: "home", name: "robin", path: MAC }] },
  { id: "lab", name: "lab", kind: "server", online: true, top: LAB, home: LAB, sep: "/",
    places: [{ id: "home", name: "robin", path: LAB }] },
  { id: "farm", name: "farm", kind: "server", online: false, top: "/home/robin", home: "/home/robin", sep: "/",
    places: [{ id: "home", name: "robin", path: "/home/robin" }] },
];

function server({ labDown = false, untrusted = [] as string[] } = {}){
  const trees: typeof TREES = structuredClone(TREES);
  const asked: string[] = [], trusted: string[] = [];
  const listing = (machine: string, p: string) => {
    const top = machine === "this" ? MAC : LAB;
    const rel = p === top ? [] : p.slice(top.length + 1).split("/");
    const trail = [{ name: "robin", path: top }];
    rel.forEach((n, i) => trail.push({ name: n, path: top + "/" + rel.slice(0, i + 1).join("/") }));
    return { machine, path: p, name: p === top ? "robin" : rel.at(-1), short: p === top ? "~" : "~/" + rel.join("/"),
      top, parent: p === top ? null : p.slice(0, p.lastIndexOf("/")), trail, more: 0, unreadable: false,
      dirs: trees[machine][p].slice().sort().map(n => ({ name: n, path: p + "/" + n, modified: 0, items: trees[machine][p + "/" + n].length })) };
  };
  async function ask(url: string, init?: RequestInit){
    asked.push((init && init.method === "POST" ? "POST " : "") + url);
    const u = new URL(url, "http://board");
    const machine = u.searchParams.get("machine") || "this";
    if (u.pathname === "/machines") return { ok: true, status: 200, json: { machines: MACHINES } };
    if (u.pathname === "/dirs"){
      if (machine === "lab" && labDown) return { ok: false, status: 400, json: { error: "lab is not connected" } };
      const p = u.searchParams.get("path") || (machine === "this" ? MAC : LAB);
      if (!(p in trees[machine])) return { ok: false, status: 400, json: { error: "no folder there" } };
      return { ok: true, status: 200, json: listing(machine, p) };
    }
    if (u.pathname === "/mkdir"){
      const p = u.searchParams.get("path")!, n = u.searchParams.get("name")!;
      trees[machine][p].push(n); trees[machine][p + "/" + n] = [];
      return { ok: true, status: 200, json: { ok: true, name: n, path: p + "/" + n } };
    }
    // trusted per machine: every folder but those the test names, until a yes is posted there
    if (u.pathname === "/trust"){
      if (init && init.method === "POST"){
        trusted.push(machine + ":" + String(init.body));
        return { ok: true, status: 200, json: { ok: true, path: String(init.body) } };
      }
      const p = u.searchParams.get("path")!;
      return { ok: true, status: 200, json: { path: p, trusted: trusted.includes(machine + ":" + p) || !untrusted.includes(machine + ":" + p) } };
    }
    throw new Error("unexpected " + url);
  }
  return { ask, asked, trusted };
}
const store = (): FolderPickerTestStore => { const m = new Map<string, string>(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) }; };
async function picker(opts: FolderPickerOptions = {}, over: { labDown?: boolean; untrusted?: string[] } = {}){
  const s = server(over);
  const p = new FP.Picker(opts, { ask: s.ask, store: store(), now: () => 0 });
  await p.start();
  return { p, s };
}
const names: (p: FolderPickerTestPicker) => string[] = p => p.rows().map(r => r.name);

test("a server under Machines opens at its home, listed there, and each machine keeps its own place", async () => {
  const { p, s } = await picker();
  assert.equal(p.machineId, "this");
  await p.choosePlace("lab");
  assert.equal(p.machineId, "lab");
  assert.equal(p.place, "lab");
  assert.equal(p.at!.path, LAB);
  assert.deepEqual(names(p), ["jobs", "notes"]);
  // its home was listed once, when the picker opened, and the switch asked for nothing more
  assert.deepEqual(s.asked.filter(u => u.startsWith("/dirs") && u.includes("machine=lab")), ["/dirs?path=%2Fhome%2Frobin&machine=lab"]);
  await p.go(LAB + "/jobs");
  assert.equal(s.asked.at(-1), "/dirs?path=%2Fhome%2Frobin%2Fjobs&machine=lab");
  // and back to this Mac, where it was, at once
  await p.choosePlace("this");
  assert.equal(p.machineId, "this");
  assert.equal(p.at!.path, MAC);
  assert.equal(s.asked.at(-1), "/dirs?path=%2Fhome%2Frobin%2Fjobs&machine=lab", "going back asked for nothing");
  // the server is where it was left
  await p.choosePlace("lab");
  assert.equal(p.at!.path, LAB + "/jobs");
  assert.deepEqual(names(p), ["nightly"]);
});

test("a folder chosen on a server names that machine", async () => {
  let given = null;
  const { p } = await picker({ choose: async folder => { given = folder; return null; } });
  await p.choosePlace("lab");
  await p.go(LAB + "/jobs/nightly");
  const folder = await p.choose();
  assert.deepEqual(folder, { machine: "lab", path: LAB + "/jobs/nightly", name: "nightly", short: "~/jobs/nightly" });
  assert.deepEqual(given, folder);
});

test("a new folder on a server is made there", async () => {
  const { p, s } = await picker();
  await p.choosePlace("lab");
  p.newFolder();
  await p.nameFolder("made");
  assert.ok(s.asked.includes("POST /mkdir?path=%2Fhome%2Frobin&name=made&machine=lab"));
  assert.deepEqual(names(p), ["jobs", "made", "notes"]);
});

test("this Mac's listings are not used for a server's columns", async () => {
  const { p } = await picker({ kind: "panel" });
  await p.setView("columns");
  await p.go(MAC + "/notes");
  await p.choosePlace("lab");
  await p.go(LAB + "/notes");
  for (const column of p.columns()) assert.ok(column.listing === null || column.listing.machine === "lab", column.path);
  assert.ok(p.columns().every(c => c.path.startsWith(LAB)));
});

test("an offline server is not asked for folders: it takes the place of the old machine, faded, and says so", async () => {
  const { p, s } = await picker({ kind: "drop" });
  assert.equal(await p.choosePlace("farm"), false);
  assert.equal(p.machineId, "farm");
  assert.equal(p.at, null, "none of this Mac's folders stay on show under farm's name");
  assert.deepEqual(names(p), []);
  assert.equal(p.unready, true);
  assert.ok(!s.asked.some(u => u.startsWith("/dirs") && u.includes("machine=farm")), "farm was asked for folders");
  const html = p.drawDrop();
  assert.match(html, /<button type="button" class="fp-sg fp-on fp-off" data-a="place" data-p="farm"/, "its name is faded");
  assert.match(html, /<div class="fp-msg">farm is offline<\/div>/);
  assert.doesNotMatch(html, /fp-dot|fp-tag|>offline</, "no dot and no tag: the name is faded and the well says it");
  assert.match(html, /<button type="button" class="fp-go fp-open" data-a="choose" disabled>/);
  assert.equal(p.paneKey(), "farm:off");
  // and the panel
  const panel = new FP.Picker({}, { ask: s.ask, store: store(), now: () => 0 });
  await panel.start();
  await panel.choosePlace("farm");
  assert.match(panel.drawPanel(), /fp-sbi fp-on fp-off" data-a="place" data-p="farm"/);
  assert.match(panel.drawPanel().replace(/<[^>]+>/g, " "), /farm is offline/);
  assert.doesNotMatch(panel.drawPanel(), /fp-dot|fp-tag/);
});

test("a machine that was offline when the picker opened is asked about again when it is chosen", async () => {
  const s = server();
  let farmUp = false;
  const ask = async (url: string, init?: RequestInit): Promise<PickerAnswer> => {
    const r = (await s.ask(url, init)) as PickerAnswer;
    if (url === "/machines" && farmUp) return { ...r, json: { machines: r.json!.machines!.map(m => m.id === "farm" ? { ...m, online: true } : m) } };
    return r;
  };
  const p = new FP.Picker({}, { ask, store: store(), now: () => 0 });
  await p.start();
  await p.choosePlace("farm");
  assert.equal(p.M!.online, false);
  assert.equal(p.machineId, "farm");
  farmUp = true;
  await p.choosePlace("this");
  await p.choosePlace("farm");
  await new Promise(r => setTimeout(r, 20));
  assert.equal(p.M!.online, true, "the board's new answer is taken");
  assert.equal(p.machineId, "farm");
});

test("a switch puts the other machine on show at once: never the old machine's folders under the new name", async () => {
  const s = server();
  let release!: () => void;
  const held = new Promise<void>(r => { release = r; });
  // this server's folders come only when the test lets them
  const ask = async (url: string, init?: RequestInit): Promise<PickerAnswer> => {
    if (url.includes("machine=lab") && url.startsWith("/dirs")) await held;
    return s.ask(url, init);
  };
  const p = new FP.Picker({ kind: "drop" }, { ask, store: store(), now: () => 0 });
  await p.start();
  assert.deepEqual(names(p), ["notes"]);
  const going = p.choosePlace("lab");
  // the same moment: lab is on show, with no folders yet, and none of this Mac's
  assert.equal(p.machineId, "lab");
  assert.equal(p.at, null);
  assert.deepEqual(names(p), []);
  assert.doesNotMatch(p.drawDrop(), /notes/, "a name of this Mac's is on show under lab");
  assert.doesNotMatch(p.drawPanel(), /fp-fr/, "a folder of this Mac's is on show under lab");
  assert.match(p.drawDrop(), /class="fp-sg fp-on"[^>]*data-p="lab"/, "lab's switch is on");
  assert.equal(p.paneKey(), "lab:wait");
  assert.equal(p.off, true);
  // a slow answer says it is on its way, with nothing else on show
  await new Promise(r => setTimeout(r, 250));
  assert.match(p.drawDrop(), /<div class="fp-ld"><span class="fp-spin">\|<\/span><\/div>/);
  release();
  await going;
  assert.equal(p.at!.path, LAB);
  assert.deepEqual(names(p), ["jobs", "notes"]);
  assert.equal(p.paneKey(), "lab:" + LAB);
  assert.equal(p.off, false);
});

test("a machine that is gone to is not asked twice when its home folder is already on its way", async () => {
  const s = server();
  let release!: () => void;
  const held = new Promise<void>(r => { release = r; });
  const ask = async (url: string, init?: RequestInit): Promise<PickerAnswer> => {
    if (url.includes("machine=lab") && url.startsWith("/dirs")) await held;
    return s.ask(url, init);
  };
  const p = new FP.Picker({}, { ask, store: store(), now: () => 0 });
  await p.start();
  const going = p.choosePlace("lab");
  release();
  await going;
  assert.equal(p.at!.path, LAB);
  assert.equal(s.asked.filter(u => u.startsWith("/dirs") && u.includes("machine=lab")).length, 1);
});

test("a server that cannot be listed is the one on show, and says why in place of folders", async () => {
  const { p } = await picker({ kind: "drop" }, { labDown: true });
  await p.go(MAC + "/notes");
  assert.equal(await p.choosePlace("lab"), false);
  assert.equal(p.machineId, "lab");
  assert.equal(p.at, null);
  assert.equal(p.note, "Lab is not connected");
  assert.match(p.drawDrop(), /<div class="fp-well"><div class="fp-pane fp-cur" data-k="lab:wait"><div class="fp-msg">Lab is not connected<\/div><\/div><\/div>/);
  assert.doesNotMatch(p.drawDrop(), /fp-err/, "said once");
  // and this Mac is where it was left
  await p.choosePlace("this");
  assert.equal(p.at!.path, MAC + "/notes");
});

test("the picker opens where it was left, on that machine, and at home when that cannot be listed", async () => {
  const kept = store();
  const first = new FP.Picker({}, { ask: server().ask, store: kept, now: () => 0 });
  await first.start();
  await first.choosePlace("lab");
  await first.go(LAB + "/jobs");
  first.remember(false);
  assert.deepEqual(JSON.parse(kept.getItem("folderlast")!), { m: "lab", p: LAB + "/jobs" });
  const again = new FP.Picker({}, { ask: server().ask, store: kept, now: () => 0 });
  await again.start();
  assert.equal(again.machineId, "lab");
  assert.equal(again.at!.path, LAB + "/jobs");
  assert.equal(again.place, "lab");
  // this Mac was never looked at, and its home is ready for a switch
  await again.choosePlace("this");
  assert.equal(again.at!.path, MAC);
  // after a folder is chosen, the picker opens at the folder that holds it
  const chosen = new FP.Picker({}, { ask: server().ask, store: kept, now: () => 0 });
  await chosen.start();
  await chosen.go(LAB + "/jobs/nightly");
  assert.equal((await chosen.choose())!.path, LAB + "/jobs/nightly");
  chosen.remember(true);
  assert.deepEqual(JSON.parse(kept.getItem("folderlast")!), { m: "lab", p: LAB + "/jobs" });
  // a place that is gone, a machine that is gone and one that is offline: home
  for (const gone of [{ m: "lab", p: "/home/robin/removed" }, { m: "vanished", p: "/x" }, { m: "farm", p: "/home/robin" }]) {
    const had = store();
    had.setItem("folderlast", JSON.stringify(gone));
    const q = new FP.Picker({}, { ask: server().ask, store: had, now: () => 0 });
    await q.start();
    assert.equal(q.machineId, "this", JSON.stringify(gone));
    assert.equal(q.at!.path, MAC);
    assert.equal(q.note, "");
  }
  // a folder asked for by the page is opened first, and the record is not read
  const asked = new FP.Picker({ start: MAC + "/notes" }, { ask: server().ask, store: kept, now: () => 0 });
  await asked.start();
  assert.equal(asked.at!.path, MAC + "/notes");
});

test("a folder on a server the board does not trust is asked about, and the yes names the server", async () => {
  let given = null;
  const { p, s } = await picker({ choose: async folder => { given = folder; return null; } }, { untrusted: ["lab:" + LAB + "/jobs"] });
  await p.choosePlace("lab");
  await p.go(LAB + "/jobs");
  assert.equal(await p.choose(), null);
  assert.equal(s.asked.at(-1), "/trust?path=%2Fhome%2Frobin%2Fjobs&machine=lab");
  assert.equal(p.trust!.path, LAB + "/jobs");
  assert.equal(given, null);
  const folder = await p.acceptTrust();
  assert.ok(s.asked.includes("POST /trust?machine=lab"));
  assert.deepEqual(s.trusted, ["lab:" + LAB + "/jobs"]);
  assert.deepEqual(folder, { machine: "lab", path: LAB + "/jobs", name: "jobs", short: "~/jobs" });
  assert.deepEqual(given, folder);
});

test("an offline machine shows the place it was left at in its trail and on Open, which stays shut", async () => {
  const s = server();
  const mem = new Map<string, string>([["folderlast", JSON.stringify({ m: "farm", p: "/home/robin/jobs/nightly" })]]);
  const p = new FP.Picker({ kind: "drop" }, { ask: s.ask, store: { getItem: k => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, String(v)) }, now: () => 0 });
  await p.start();
  await p.choosePlace("farm");
  const html = p.drawDrop();
  assert.match(html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " "), /jobs \/ nightly/, "the trail names the place it was left at");
  assert.match(html, /<span class="fp-gn" data-full="nightly">nightly<\/span>/);
  assert.match(html, /class="fp-go fp-open" data-a="choose" disabled/);
  assert.doesNotMatch(html, /class="fp-crumb"[^>]* data-a="goto"/, "no crumb leads anywhere");
  assert.match(html, /farm is offline/);
  assert.ok(!s.asked.some(u => u.startsWith("/dirs") && u.includes("machine=farm")), "farm was not asked for folders");
});
