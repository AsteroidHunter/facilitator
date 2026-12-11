// A card's magic box through the real routes: what an agent sends is kept
// beside state.json for that card alone, the card says only that a box exists,
// the page reads the content back as JSON (a picture with the upload's
// sandbox), closing hides without losing anything, and nothing the board would
// not keep for a message is kept for a box. No browser is started.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const { readFile, readdir, stat }: typeof import("node:fs/promises") = require("node:fs/promises");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { ROOT, startBoard }: import("./board-fixture.cts").Api = require("./board-fixture.cts");

let board: BoardFixture;

const PNG = Buffer.concat([Buffer.from("89504e470d0a1a0a0000000d49484452", "hex"), Buffer.alloc(64, 7)]);
const CLEAN_SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8"/></svg>');
const SCRIPT_SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><rect onload="alert(1)"/></svg>');

before(async () => { board = await startBoard({ env: { FACILITATOR_CHECK_WAIT: "2" } }); });
after(async () => { if (board) await board.stop(); });

const open = (box: string, kind: string, body: BodyInit, extra = "") =>
  fetch(`${board.origin}/magic?box=${encodeURIComponent(box)}&kind=${kind}${extra}`, { method: "POST", body });
const json: (response: Response) => Promise<{ status: number; body: any }> = async response => ({ status: response.status, body: await response.json() });
const card: (id: string) => Promise<BrowserFixtureBoardCard | undefined> = async id => (await (await fetch(board.origin + "/state")).json() as BrowserFixtureBoardState).boxes.find(b => b.id === id);
const files = async () => (await readdir(path.join(board.data, "magic-boxes")).catch(() => [])).filter(n => !n.startsWith("."));

test("each kind is kept, answered and read back for its own card", async () => {
  const cases = [["text", "plain *words*\nsecond line"], ["markdown", "# Title\n\n- one"],
    ["html", "<!doctype html><p id=x>hi</p><script>x.textContent='ran'</script>"]];
  for (const [kind, words] of cases) {
    const answer = await json(await open("0", kind, words, "&title=" + encodeURIComponent("A  title")));
    assert.equal(answer.status, 200, kind);
    assert.equal(answer.body.ok, true);
    assert.equal(answer.body.kind, kind);
    assert.equal(answer.body.shown, "inline");
    const read = await fetch(`${board.origin}/magic/body?box=0`);
    assert.equal(read.headers.get("content-type"), "application/json");
    assert.equal(read.headers.get("x-content-type-options"), "nosniff");
    assert.equal(read.headers.get("cache-control"), "no-store");
    const body = await read.json();
    assert.equal(body.kind, kind);
    assert.equal(body.title, "A title", "spaces in a title are collapsed");
    assert.equal(body.rev, answer.body.rev);
    assert.equal(body[kind === "html" ? "html" : "text"], words);
    const magic = (await card("0"))!.magic;
    assert.deepEqual({ open: magic.open, kind: magic.kind, rev: magic.rev }, { open: true, kind, rev: answer.body.rev });
  }
  assert.equal((await card("1.1"))!.magic, undefined, "a card with no box carries no field");
});

test("a picture is kept by what it is and served unable to run anything", async () => {
  for (const [bytes, type] of [[PNG, "image/png"], [CLEAN_SVG, "image/svg+xml"]]) {
    const answer = await json(await open("0", "image", bytes));
    assert.equal(answer.status, 200);
    const body = await (await fetch(`${board.origin}/magic/body?box=0`)).json();
    assert.equal(body.src, `/magic/img?box=0&rev=${answer.body.rev}`);
    const picture = await fetch(board.origin + body.src);
    assert.equal(picture.status, 200);
    assert.equal(picture.headers.get("content-type"), type);
    assert.equal(picture.headers.get("x-content-type-options"), "nosniff");
    assert.equal(picture.headers.get("content-security-policy"), "sandbox");
    assert.deepEqual(Buffer.from(await picture.arrayBuffer()), bytes);
  }
});

test("only the newest revision's files are kept, readable only by this account", async () => {
  await open("0", "image", PNG);
  const last = (await json(await open("0", "markdown", "kept"))).body.rev;
  assert.deepEqual(await files(), [`0-${last}.json`]);
  assert.equal((await stat(path.join(board.data, "magic-boxes"))).mode & 0o777, 0o700);
  assert.equal((await stat(path.join(board.data, "magic-boxes", `0-${last}.json`))).mode & 0o777, 0o600);
});

test("closing hides the box and keeps it; reopening shows it again", async () => {
  const rev = (await json(await open("0", "text", "still here"))).body.rev;
  let answer = await json(await fetch(`${board.origin}/magic/close?box=0`, { method: "POST" }));
  assert.deepEqual(answer, { status: 200, body: { ok: true, box: "0", open: false, rev } });
  assert.equal((await card("0"))!.magic.open, false);
  const kept = await (await fetch(`${board.origin}/magic/body?box=0`)).json();
  assert.equal(kept.text, "still here");
  answer = await json(await fetch(`${board.origin}/magic/reopen?box=0`, { method: "POST" }));
  assert.equal(answer.body.open, true);
  assert.equal((await card("0"))!.magic.open, true);
  const described = await json(await fetch(`${board.origin}/magic?box=0`));
  assert.equal(described.status, 200);
  assert.deepEqual(Object.keys(described.body).sort(), ["box", "kind", "open", "rev", "shown", "title", "ts"]);
});

test("a box keeps no line style: there is one line, so nothing is chosen, kept or alternated", async () => {
  const close: (id: string) => Promise<Response> = id => fetch(`${board.origin}/magic/close?box=${encodeURIComponent(id)}`, { method: "POST" });
  const keys: (id: string) => Promise<string[]> = async id => Object.keys((await card(id))!.magic).sort();
  // a fill that opens a closed or empty box names no layout, and nor does
  // anything the box goes through after it
  await close("0");
  await open("0", "text", "a new box");
  assert.deepEqual(await keys("0"), ["kind", "open", "rev", "ts"]);
  await open("0", "markdown", "revised");
  await open("0", "html", "<p>revised again</p>");
  await close("0");
  await fetch(`${board.origin}/magic/reopen?box=0`, { method: "POST" });
  assert.deepEqual(await keys("0"), ["kind", "open", "rev", "ts"]);
  await board.restart();
  assert.deepEqual(await keys("0"), ["kind", "open", "rev", "ts"]);
  // new boxes on one card and another of its own: the same
  const other = (await (await fetch(`${board.origin}/create?project=facilitator`, { method: "POST", body: "" })).json()).id;
  for (let i = 0; i < 6; i++) {
    const id = i % 2 ? other : "0";
    await close(id);
    await open(id, "text", "new box " + i);
    assert.deepEqual(await keys(id), ["kind", "open", "rev", "ts"], "box " + id);
  }
  await close(other);
  await fetch(`${board.origin}/close?box=${other}`, { method: "POST" });
  // a box saved before this change with a style kept: the board still reads
  // it (the page draws the one line whatever it says), and the box's next
  // version leaves it behind
  await close("0");
  await open("0", "text", "opened before the change");
  await board.restart(async () => {
    const file = path.join(board.data, "state.json"), state: MagicBoxRoutesSavedState = JSON.parse(fs.readFileSync(file, "utf8"));
    state.boxes.find(b => b.id === "0")!.magic!.lines = 2;
    fs.writeFileSync(file, JSON.stringify(state));
  });
  assert.equal((await card("0"))!.magic.lines, 2, "the board did not read the older box");
  assert.equal((await card("0"))!.magic.open, true);
  await open("0", "markdown", "revised");
  assert.deepEqual(await keys("0"), ["kind", "open", "rev", "ts"], "a box's next version keeps the old style");
  // an agent reading its box back is not told
  const described = await json(await fetch(`${board.origin}/magic?box=0`));
  assert.ok(!("lines" in described.body));
});

test("what is wrong is refused and nothing is kept for it", async () => {
  const before = await card("0");
  const refusals: [Response, number][] = [
    [await open("nope", "text", "x"), 400],
    [await open("0", "video", "x"), 400],
    [await open("0", "text", "   \n"), 400],
    [await open("0", "text", "x", "&title=" + "t".repeat(121)), 400],
    [await open("0", "text", Buffer.alloc(1024 * 1024 + 1, 97)), 413],
    [await open("0", "image", Buffer.alloc(10 * 1024 * 1024 + 1, 1)), 413],
    [await open("0", "image", Buffer.from("<html><body>not a picture</body></html>")), 415],
    [await open("0", "image", SCRIPT_SVG), 415],
    [await fetch(`${board.origin}/magic/close?box=1.1`, { method: "POST" }), 404],
    [await fetch(`${board.origin}/magic/reopen?box=1.1`, { method: "POST" }), 404],
    [await fetch(`${board.origin}/magic?box=1.1`), 404],
    [await fetch(`${board.origin}/magic/body?box=1.1`), 404],
    [await fetch(`${board.origin}/magic/img?box=1.1`), 404],
    [await fetch(`${board.origin}/magic?box=nope`), 400],
  ];
  for (const [response, status] of refusals) assert.equal(response.status, status, await response.text());
  assert.deepEqual((await card("0"))!.magic, before!.magic);
});

test("a web address that is not https or not public is refused before anything is fetched", async () => {
  const before = await card("0");
  for (const [kind, address] of [["url", "http://example.org/"], ["url", "https://127.0.0.1:1/"],
    ["url", "https://localhost/"], ["url", "https://printer.local/"], ["url", "https://[::1]/"],
    ["url", "https://example.org/\nhttps://example.com/"], ["url", "not an address"],
    ["image", "https://192.168.1.1/picture.png"], ["image", "http://example.org/picture.png"]]) {
    const answer = await json(await open("0", kind, address));
    assert.equal(answer.status, 400, `${kind} ${address}`);
    assert.equal(typeof answer.body.error, "string");
  }
  assert.deepEqual((await card("0"))!.magic, before!.magic);
});

test("a markdown box with a picture at a private address is refused and leaves the box as it was", async () => {
  const before = await card("0");
  const answer = await json(await open("0", "markdown", "goat\n![a goat](https://192.168.1.1/goat.png)"));
  assert.equal(answer.status, 400);
  assert.equal(typeof answer.body.error, "string");
  assert.deepEqual((await card("0"))!.magic, before!.magic);
});

test("a markdown box with a picture the board cannot keep is refused in words, leaves the box as it was and keeps no file", async () => {
  const before = await card("0");
  const uploads = path.join(board.data, "uploads");
  const held = async () => (await readdir(uploads).catch(() => [])).sort();
  const had = await held();
  const cases: [string, string][] = [
    ["![a](http://upload.example.org/goat.png)", "only https addresses"],
    ["![a](DATA:image/png;base64,iVBORw0KGgo=)", "as data"],
    ["![a][g]\n\n[g]: https://upload.example.org/goat.png", "as a reference"],
    ["![a](https://192.168.1.1/a.png)\n![b](https://upload.example.org/b.png)", ""],
  ];
  for (const [words, said] of cases) {
    const answer = await json(await open("0", "markdown", words));
    assert.equal(answer.status, 400, words);
    assert.match(answer.body.error, new RegExp(said), words);
    if (said) assert.match(answer.body.error, /inline as an https address/);
  }
  assert.deepEqual(await held(), had);
  assert.deepEqual((await card("0"))!.magic, before!.magic);
  const left = await json(await open("0", "markdown", "no picture here: `![a](https://example.org/a.png)` and \\![b](https://example.org/b.png)\n\n    ![c](https://example.org/c.png)"));
  assert.equal(left.status, 200, "pictures in code or escaped are not fetched");
});

test("the transcript says a box was opened and closed, never what it held", async () => {
  await open("0", "markdown", "a secret plan", "&title=Secret");
  await fetch(`${board.origin}/magic/close?box=0`, { method: "POST" });
  const rows = (await readFile(path.join(board.data, "transcript.jsonl"), "utf8"))
    .trim().split("\n").map(line => JSON.parse(line)).filter(row => row.kind === "magic");
  assert.ok(rows.length >= 2);
  const text = JSON.stringify(rows);
  assert.ok(!text.includes("secret") && !text.includes("Secret"), text);
  assert.deepEqual(rows.at(-2).magic, "markdown");
  assert.equal(rows.at(-1).action, "close");
});

test("a box outlives a restart", async () => {
  const rev = (await json(await open("0", "text", "after restart"))).body.rev;
  await board.restart();
  const body = await (await fetch(`${board.origin}/magic/body?box=0`)).json();
  assert.equal(body.text, "after restart");
  assert.equal(body.rev, rev);
});

test("a card that is removed takes its box with it", async () => {
  const made = await (await fetch(`${board.origin}/create?project=facilitator`, { method: "POST", body: "" })).json();
  await open(made.id, "text", "short lived");
  assert.ok((await files()).some(name => name.startsWith(made.id + "-")));
  assert.equal((await fetch(`${board.origin}/close?box=${made.id}`, { method: "POST" })).status, 200);
  assert.equal(await card(made.id), undefined, "an empty card is removed by close");
  assert.ok(!(await files()).some(name => name.startsWith(made.id + "-")));
});

test("another website cannot fill a box; through the phone's bridge a signed-in phone only reads and closes one", async () => {
  const refused = await board.call("POST", "/magic?box=0&kind=text", "from elsewhere",
    { Origin: "https://elsewhere.example", "Sec-Fetch-Site": "cross-site" });
  assert.equal(refused.status, 403);
  const gate = fs.readFileSync(path.join(ROOT, "bridge_gate.py"), "utf8");
  const local = gate.match(/LOCAL_ONLY = frozenset\(\{([^}]*)\}\)/)![1];
  // filling, reading back and reopening are the agents' on the Mac: never answered through the bridge
  for (const route of ["/magic", "/magic/reopen", "/magic/check-page"]) {
    assert.ok(local.includes(`"${route}"`), route);
    const phone = await fetch(`http://127.0.0.1:${board.port + 1}${route}?box=0`);
    assert.equal(phone.status, 404, `${route} through the phone's port`);
  }
  // what a box holds, its picture and its red light are the phone's too, signed in only
  // and so is what a page keeps of itself and the board page's answer to a page waiting to be checked, which the phone's page may draw
  for (const [route, method] of [["/magic/body", "GET"], ["/magic/img", "GET"], ["/magic/close", "POST"], ["/magic/store", "GET"], ["/magic/store", "POST"],
    ["/magic/check", "GET"], ["/magic/check", "POST"]]) {
    assert.ok(!local.includes(`"${route}"`), route);
    const phone = await fetch(`http://127.0.0.1:${board.port + 1}${route}?box=0`, { method });
    assert.equal(phone.status, 401, `${route} through the phone's port with no session`);
  }
});

// ---- the check before a page is posted, and what a page keeps of itself ----------------
// An html page is held for an open board page, which draws it and says what is wrong; the board's own page and an
// agent are told apart as everywhere else (Origin and Sec-Fetch-Site, which curl and the command do not send).
const pause: (ms: number) => Promise<void> = ms => new Promise(resolve => setTimeout(resolve, ms));
const page = async (method: string, route: string, body?: string) => {
  const r = await board.call(method, route, body);
  let parsed: any = r.text;
  try { parsed = JSON.parse(r.text); } catch {}
  return { status: r.status, body: parsed };
};
const agent = async (method: string, route: string, body?: string) => json(await fetch(board.origin + route, { method, body }));
const HTML = "<!doctype html><p>a page</p>";
// the live line a board page holds open (GET /events), which is what tells the board someone is there to draw a page
async function withLine<T>(run: () => Promise<T>): Promise<T> {
  const stop = new AbortController();
  const line = await fetch(board.origin + "/events", { signal: stop.signal });
  await line.body!.getReader().read();
  try { return await run(); } finally { stop.abort(); }
}
// the pages waiting to be drawn, as the board's reading carries them
const waiting: () => Promise<{ id: string; box: string }[]> = async () => (await (await fetch(board.origin + "/state")).json()).checks;
async function waitFor(): Promise<{ id: string; box: string }[]> {
  for (let n = 0; n < 100; n++) { const list = await waiting(); if (list.length) return list; await pause(30); }
  throw new Error("no page was held for the check");
}
const NOTHING = { ran: true, refuse: [], warn: [] };
const SPILL = { ran: true, refuse: [{ code: "spill", text: "The whole page is wider than the phone's box.", fix: "Narrow it." }], warn: [{ code: "taps", text: "Small taps." }] };
// post a page while a board page answers the check with verdict; null: nobody answers
async function posted(html: string, verdict: object | null, extra = "") {
  return withLine(async () => {
    const posting = fetch(`${board.origin}/magic?box=0&kind=html${extra}`, { method: "POST", body: html }).then(json);
    if (verdict) {
      const [held] = await waitFor();
      const got = await page("GET", `/magic/check?id=${held.id}`);
      assert.equal(got.status, 200);
      assert.deepEqual({ ...got.body, id: "" }, { id: "", box: "0", html, width: got.body.width, widget: got.body.widget });
      assert.deepEqual(await waiting(), [], "taken: the other pages are no longer told of it");
      assert.equal((await page("GET", `/magic/check?id=${held.id}`)).status, 404, "and cannot take it");
      assert.equal((await page("POST", `/magic/check?id=${held.id}`, JSON.stringify(verdict))).status, 200);
    }
    return posting;
  });
}

test("with no board page open an html page is posted unchecked, at once, and the box's record says so", async () => {
  const began = Date.now();
  const answer = await json(await open("0", "html", HTML));
  assert.equal(answer.status, 200);
  assert.ok(Date.now() - began < 1500, "nobody is waited for");
  assert.deepEqual(answer.body.check, { ran: false, warnings: [] });
  assert.equal(answer.body.width, undefined);
  const shown = await (await fetch(`${board.origin}/magic?box=0`)).json();
  assert.deepEqual(shown.check, { ran: false, warnings: [] }, "show tells an agent what was checked");
  for (const kind of ["text", "markdown"]) assert.equal((await json(await open("0", kind, "x"))).body.check, undefined, "only a page is checked");
});

test("a page held for the check is drawn and answered by a board page; a pass posts it with the warnings", async () => {
  const answer = await posted(HTML, { ran: true, refuse: [], warn: [{ code: "taps", text: "Small taps." }] });
  assert.equal(answer.status, 200);
  assert.deepEqual(answer.body.check, { ran: true, warnings: [{ code: "taps", text: "Small taps." }] });
  assert.equal((await (await fetch(`${board.origin}/magic/body?box=0`)).json()).html, HTML);
});

test("a refused page is not posted: 422 with each fault, its fix and how to post it anyway, and the box is as it was", async () => {
  const before = (await card("0"))!.magic;
  const answer = await posted(HTML + "<!--refused-->", SPILL);
  assert.equal(answer.status, 422);
  assert.match(answer.body.error, /did not post it/);
  assert.match(answer.body.error, /1\. The whole page is wider than the phone's box\. Narrow it\./);
  assert.match(answer.body.error, /Small taps\./);
  assert.match(answer.body.error, /--anyway "REASON"/);
  assert.deepEqual(answer.body.refused, SPILL.refuse);
  assert.deepEqual(answer.body.warnings, SPILL.warn);
  assert.deepEqual((await card("0"))!.magic, before, "nothing was kept");
});

test("a refused page is posted when its agent says why, and the reason stays with the box", async () => {
  const answer = await posted(HTML + "<!--anyway-->", SPILL, "&anyway=" + encodeURIComponent("  a   copy of the board, wide on purpose "));
  assert.equal(answer.status, 200);
  assert.equal(answer.body.check.anyway, "a copy of the board, wide on purpose", "spaces are collapsed");
  assert.deepEqual(answer.body.check.refused, SPILL.refuse);
  const shown = await (await fetch(`${board.origin}/magic?box=0`)).json();
  assert.equal(shown.check.anyway, "a copy of the board, wide on purpose");
  // a reason that is no reason, one that is too long, and one for a box that is no page
  for (const [extra, kind, why] of [["&anyway=%20%20", "html", /reason/], ["&anyway=" + "x".repeat(301), "html", /300/], ["&anyway=ok", "text", /only an html page/]])
    assert.equal((await json(await open("0", kind as string, "x", extra as string))).status, 400, extra as string);
});

test("a page's own mark of a design width is kept with the box; one out of range is not taken, and the page is told", async () => {
  const wide = await json(await open("0", "html", '<!doctype html><meta name="box" content="width=1440"><p>copy</p>'));
  assert.equal(wide.body.width, 1440);
  assert.equal((await (await fetch(`${board.origin}/magic/body?box=0`)).json()).width, 1440);
  assert.equal((await (await fetch(`${board.origin}/magic?box=0`)).json()).width, 1440);
  const out = await json(await open("0", "html", '<!doctype html><meta name="box" content="width=99999"><p>x</p>'));
  assert.equal(out.body.width, undefined);
  assert.deepEqual(out.body.check.warnings.map((w: { code: string }) => w.code), ["mark"]);
  assert.equal((await (await fetch(`${board.origin}/magic/body?box=0`)).json()).width, undefined, "a later page is not kept at the old width");
  // the board page that draws it is handed the width to draw it at
  const seen = await withLine(async () => {
    const posting = open("0", "html", '<meta name="box" content="width=1000"><p>x</p>');
    const [held] = await waitFor();
    const got = await page("GET", `/magic/check?id=${held.id}`);
    await page("POST", `/magic/check?id=${held.id}`, JSON.stringify(NOTHING));
    assert.equal((await json(await posting)).status, 200);
    return got.body.width;
  });
  assert.equal(seen, 1000);
});

test("a board page that never answers is waited for a few seconds, and the page is then posted unchecked", async () => {
  const began = Date.now();
  const answer = await withLine(async () => json(await open("0", "html", HTML + "<!--silent-->")));
  assert.equal(answer.status, 200);
  assert.deepEqual(answer.body.check, { ran: false, warnings: [] });
  assert.ok(Date.now() - began >= 1900, "the wait is what FACILITATOR_CHECK_WAIT says");
  assert.deepEqual(await waiting(), [], "and the page held for it is let go");
});

test("the pages' live line rings when a page is held for the check, so an open board page reads the board and finds it", async () => {
  const stop = new AbortController();
  const line = await fetch(board.origin + "/events", { signal: stop.signal });
  const reader = line.body!.getReader(), said: string[] = [];
  const quiet = (chunk: string) => [...chunk.matchAll(/"quiet":"([0-9a-f]+)"/g)].map(m => m[1]);
  const next = async () => { const { value } = await reader.read(); return new TextDecoder().decode(value); };
  const first = quiet(await next())[0];
  const posting = open("0", "html", HTML + "<!--rings-->");
  let rang = "";
  for (let n = 0; n < 40 && !rang; n++) {
    const heard = Promise.race([next(), pause(100).then(() => "")]);
    for (const q of quiet(await heard)) if (q !== first) rang = q;
    said.push(rang);
  }
  assert.ok(rang, "the line carried a new mark once the page was held");
  const [held] = await waitFor();
  assert.deepEqual(Object.keys(held).sort(), ["box", "id"], "the reading names the page and its card and nothing of what it holds");
  await page("GET", `/magic/check?id=${held.id}`);
  await page("POST", `/magic/check?id=${held.id}`, JSON.stringify(NOTHING));
  assert.equal((await json(await posting)).status, 200);
  stop.abort();
  assert.deepEqual(await waiting(), []);
});

test("only the board's own pages draw a page and answer for it; an agent may ask for one to be drawn without posting it", async () => {
  await withLine(async () => {
    const posting = open("0", "html", HTML + "<!--who-->");
    const [held] = await waitFor();
    assert.equal((await agent("GET", `/magic/check?id=${held.id}`)).status, 403, "an agent cannot take a page to draw");
    assert.equal((await agent("POST", `/magic/check?id=${held.id}`, JSON.stringify(NOTHING))).status, 403, "or answer for one");
    for (const bad of ["x", "[]", JSON.stringify({ ran: "yes", refuse: [], warn: [] }), JSON.stringify({ ran: true, refuse: [5], warn: [] })])
      assert.equal((await page("POST", `/magic/check?id=${held.id}`, bad)).status, 400, bad);
    assert.equal((await page("POST", `/magic/check?id=nope`, JSON.stringify(NOTHING))).status, 404);
    assert.equal((await page("POST", `/magic/check?id=${held.id}`, JSON.stringify(NOTHING))).status, 200);
    assert.equal((await page("POST", `/magic/check?id=${held.id}`, JSON.stringify(SPILL))).status, 404, "an answer comes once: the page is let go with it");
    assert.equal((await json(await posting)).status, 200);
  });
  // a dry run draws a page and posts nothing
  const before = (await card("0"))!.magic;
  const dry = await withLine(async () => {
    const asking = agent("POST", "/magic/check-page?box=0", HTML + "<!--dry-->");
    const [held] = await waitFor();
    await page("GET", `/magic/check?id=${held.id}`);
    await page("POST", `/magic/check?id=${held.id}`, JSON.stringify({ ran: true, refuse: [], warn: [{ code: "taps", text: "Small taps." }] }));
    return asking;
  });
  assert.deepEqual(dry, { status: 200, body: { ok: true, box: "0", check: { ran: true, warnings: [{ code: "taps", text: "Small taps." }] } } });
  const refused = await withLine(async () => {
    const asking = agent("POST", "/magic/check-page?box=0", HTML + "<!--dry2-->");
    const [held] = await waitFor();
    await page("GET", `/magic/check?id=${held.id}`);
    await page("POST", `/magic/check?id=${held.id}`, JSON.stringify(SPILL));
    return asking;
  });
  assert.equal(refused.status, 422);
  assert.match(refused.body.error, /did not post it/);
  assert.deepEqual((await card("0"))!.magic, before, "neither run changed the box");
  assert.equal((await agent("POST", "/magic/check-page?box=nope", HTML)).status, 400);
  assert.equal((await agent("POST", "/magic/check-page?box=0", "  ")).status, 400);
});

const store = (box: string, rev: number | string, body: unknown) => page("POST", `/magic/store?box=${box}&rev=${rev}`, typeof body === "string" ? body : JSON.stringify(body));
test("what a page keeps of itself is kept by the board's own page only, whole, and handed back with the page", async () => {
  const rev = (await json(await open("0", "html", HTML + "<!--store-->"))).body.rev;
  assert.equal((await (await fetch(`${board.origin}/magic/body?box=0`)).json()).store, undefined, "nothing kept, nothing said");
  const kept = { local: { gap: "30", theme: "dark" }, fields: { "#gap": "30", "@on:1": true, ":2": "hi", "#many": ["a", "b"] } };
  assert.deepEqual(await store("0", rev, { store: kept }), { status: 200, body: { ok: true } });
  assert.deepEqual((await (await fetch(`${board.origin}/magic/body?box=0`)).json()).store, kept);
  assert.deepEqual((await (await fetch(`${board.origin}/magic/store?box=0&rev=${rev}`)).json()).store, kept);
  // a page posted again finds what the last kept
  const again = (await json(await open("0", "html", HTML + "<!--store again-->"))).body.rev;
  assert.deepEqual((await (await fetch(`${board.origin}/magic/body?box=0`)).json()).store, kept);
  // an agent keeps nothing for a page, and a page that has been replaced cannot
  assert.equal((await agent("POST", `/magic/store?box=0&rev=${again}`, JSON.stringify({ store: kept }))).status, 403);
  assert.equal((await store("0", rev, { store: { local: {}, fields: {} } })).status, 409, "the old page's late write is refused");
  assert.deepEqual((await (await fetch(`${board.origin}/magic/body?box=0`)).json()).store, kept);
  // its shape and its size
  for (const bad of ["x", "[]", { store: [] }, { store: { local: { a: 1 }, fields: {} } }, { store: { local: [], fields: {} } }, { store: { local: {}, fields: { a: 1 } } }, { store: { local: {}, fields: { a: {} } } }, {}])
    assert.equal((await store("0", again, bad)).status, 400, JSON.stringify(bad));
  assert.equal((await store("0", again, { store: { local: { big: "x".repeat(70 * 1024) }, fields: {} } })).status, 413);
  assert.equal((await store("0", again, { store: { local: { big: "x".repeat(60 * 1024) }, fields: {} } })).status, 200, "up to 64 KiB");
  assert.equal((await store("nope", again, { store: { local: {}, fields: {} } })).status, 400);
  // a box that holds no page has none
  await open("0", "text", "words");
  assert.equal((await store("0", "", { store: { local: {}, fields: {} } })).status, 404);
});

test("a page's store is separate from a widget's memory, and each goes with its card", async () => {
  const made = await (await fetch(`${board.origin}/create`, { method: "POST", body: "" })).json();
  const rev = (await json(await open(made.id, "html", HTML, "&widget=notes"))).body.rev;
  assert.equal((await page("POST", `/magic/state?box=${made.id}&rev=${rev}`, JSON.stringify({ state: { mine: 1 } }))).status, 200);
  assert.equal((await store(made.id, rev, { store: { local: { a: "1" }, fields: {} } })).status, 200);
  assert.deepEqual((await (await fetch(`${board.origin}/magic/widget?box=${made.id}`)).json()).state, { mine: 1 }, "the widget's memory is as it was");
  assert.deepEqual((await (await fetch(`${board.origin}/magic/body?box=${made.id}`)).json()).store.local, { a: "1" });
  const names = (await files()).filter(n => n.startsWith(made.id + "@"));
  assert.deepEqual(names.sort(), [`${made.id}@notes.store.json`, `${made.id}@notes.widget.json`]);
  assert.equal((await fetch(`${board.origin}/close?box=${made.id}`, { method: "POST" })).status, 200);
  assert.deepEqual((await files()).filter(n => n.startsWith(made.id)), [], "the card's files are all gone with it");
});
