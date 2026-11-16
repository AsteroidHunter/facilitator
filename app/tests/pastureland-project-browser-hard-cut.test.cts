// A project lane's isolation on the desktop pages: an active lane the board
// does not have falls back to facilitator, a ?project lock naming a lane the
// board does not have is refused, and neither ever issues a lane-scoped
// request for the lane it could not use. Invented lane names only.
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const { after, before, test }: typeof import("node:test") = require("node:test");
const { readFile }: typeof import("node:fs/promises") = require("node:fs/promises");
const { createServer }: typeof import("node:http") = require("node:http");
const path: typeof import("node:path") = require("node:path");
const puppeteer: typeof import("puppeteer-core") = require("puppeteer-core");

const ROOT = path.resolve(__dirname, "..");
const CHROME = process.env.CHROME_PATH ||
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PROJECT = "orchard";   // a project lane the board does have

let browser: import("puppeteer-core").Browser;
let server: BoardCopyPortProbe;
let origin: string;

const box = (id: string, project: string, title: string) => ({
  id, bucket: "meta", title, reply: "", done: false, replies: 0,
  ball: "you", parked: false, ts: 0, context: "", project: project,
  pending: 0, pendingTexts: [], pendingStamps: [], ws: "w1", task: null,
  worktree: "", agentTs: 0, engine: "claude", writing: false, bg: false,
  state: "new", queuePos: 0,
});

const workspace: (project: string) => Workspace = project => ({
  id: "w1", name: "main", started: 0, goal: `${project} goal`, tasks: [], current: null,
});

const STATE = {
  boxes: [
    box("0", "facilitator", "Facilitator meta"),
    box("m1", PROJECT, "Project meta"),
  ],
  pwd: "/tmp/facilitator",
  pwds: { facilitator: "/tmp/facilitator", [PROJECT]: "/tmp/" + PROJECT },
  projects: [],
  busy: { facilitator: null, [PROJECT]: null },
  queued: 0,
  title: "lane browser hard cut",
  listening: { facilitator: false, [PROJECT]: false },
  everListened: {},
  workspaces: { facilitator: [workspace("facilitator")], [PROJECT]: [workspace(PROJECT)] },
  listenerGap: { facilitator: 9999, [PROJECT]: 9999 },
  agents: {
    facilitator: { name: "claude", alive: false, offrecord: false },
    [PROJECT]: { name: "claude", alive: false, offrecord: false },
  },
};

before(async () => {
  server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url!, "http://127.0.0.1");
      const shared: Record<string, string> = {
        "/card-markdown.js": "text/javascript; charset=utf-8",
        "/card-tokens.css": "text/css; charset=utf-8",
        "/card-logic.js": "text/javascript; charset=utf-8",
        "/card-report.js": "text/javascript; charset=utf-8",
        "/compose-format.js": "text/javascript; charset=utf-8",
        "/cm-markdown.js": "text/javascript; charset=utf-8",
      };
      if (Object.hasOwn(shared, url.pathname)) {
        res.setHeader("content-type", shared[url.pathname]);
        res.end(await readFile(path.join(ROOT, url.pathname.slice(1))));
        return;
      }
      const files: Record<string, string | null> = {
        "/": "index.html",
        "/index.html": "index.html",
        "/page": "page.html",
        "/page.html": "page.html",
        "/setup.html": null,
      };
      if (Object.hasOwn(files, url.pathname)) {
        res.setHeader("content-type", "text/html; charset=utf-8");
        res.end(files[url.pathname] === null
          ? "<!doctype html><title>setup</title>"
          : await readFile(path.join(ROOT, files[url.pathname]!)));
        return;
      }
      if (url.pathname === "/state") {
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify(STATE));
        return;
      }
      if (url.pathname === "/thread") {
        res.setHeader("content-type", "application/json");
        res.end('{"messages":[]}');
        return;
      }
      if (url.pathname === "/worktrees") {
        res.setHeader("content-type", "application/json");
        res.end('{"current":"","names":[]}');
        return;
      }
      if (url.pathname === "/navfiles") {
        res.setHeader("content-type", "application/json");
        res.end('{"roots":[]}');
        return;
      }
      res.statusCode = 404;
      res.end("not found");
    } catch (error) {
      res.statusCode = 500;
      res.end(String(error));
    }
  }) as BoardCopyPortProbe;
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    args: ["--disable-background-networking", "--no-first-run"],
  });
});

after(async () => {
  if (browser) await browser.close();
  if (server) await new Promise(resolve => server.close(resolve));
});

async function preparedPage(storage: Record<string, string>, options: { holdState?: boolean } = {}) {
  const page = await browser.newPage();
  await page.goto(`${origin}/setup.html`, { waitUntil: "domcontentloaded" });
  await page.evaluate(entries => {
    localStorage.clear();
    for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, value);
  }, storage);
  const requests: string[] = [];
  page.on("request", request => requests.push(request.url()));
  let heldState: import("puppeteer-core").HTTPRequest | null = null;
  let stateSeen: Promise<void> | null = null;
  if (options.holdState) {
    await page.setRequestInterception(true);
    stateSeen = new Promise<void>(resolve => {
      page.on("request", request => {
        if (!heldState && new URL(request.url()).pathname === "/state") {
          heldState = request;
          resolve();
        } else {
          request.continue().catch(() => {});
        }
      });
    });
  }
  return {
    page,
    requests,
    stateSeen,
    releaseState: async () => {
      if (!heldState) return;
      const request = heldState;
      heldState = null;
      await request.continue();
    },
  };
}

function projectRequests(requests: string[], project: string) {
  return requests.filter(raw => {
    const url = new URL(raw);
    return url.searchParams.get("project") === project ||
      url.searchParams.get("lane") === project ||
      url.pathname === "/laneimg/" + project || url.pathname.startsWith("/laneimg/" + project + "/");
  });
}

for (const pageName of ["index.html", "page.html"]) {
  test(`${pageName} falls a stale active lane back to facilitator`, async () => {
    const fixture = await preparedPage({ activeproj: "missing-lane" }, { holdState: true });
    const { page, requests } = fixture;
    try {
      await page.goto(`${origin}/${pageName}`, { waitUntil: "domcontentloaded" });
      await fixture.stateSeen;
      await page.keyboard.down("Meta");
      await page.keyboard.press("t");
      await page.keyboard.up("Meta");
      await new Promise(resolve => setTimeout(resolve, 50));
      assert.equal(projectRequests(requests, "missing-lane").length, 0,
        "an unvalidated active lane was used before state arrived");
      await fixture.releaseState();
      await page.waitForFunction(() => activeProject === "facilitator", { timeout: 5000 });
      const result = await page.evaluate(() => ({
        runtimeProject: activeProject,
        storedProject: localStorage.getItem("activeproj"),
        staleTabs: document.querySelectorAll('#tabbar [data-project="missing-lane"]').length,
      }));
      assert.deepEqual(result, { runtimeProject: "facilitator", storedProject: null, staleTabs: 0 });
      assert.equal(projectRequests(requests, "missing-lane").length, 0,
        "the page used an active lane absent from state");
    } finally {
      await fixture.releaseState().catch(() => {});
      await page.close();
    }
  });

  test(`${pageName} refuses a project lock the board does not have`, async () => {
    const { page, requests } = await preparedPage({});
    try {
      const stateResponse = page.waitForResponse(
        response => new URL(response.url()).pathname === "/state");
      await page.goto(`${origin}/${pageName}?project=nowhere`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector("#project-refused");
      await stateResponse;
      const result = await page.evaluate(() => ({
        message: document.getElementById("project-refused")?.textContent || "",
        lane: document.body.dataset.lane || "",
        laneTabs: document.querySelectorAll('#tabbar [data-project="nowhere"]').length,
      }));
      assert.match(result.message, /Project "nowhere" is not available/);
      assert.equal(result.lane, "", "the refused lane was rendered as an active lane");
      assert.equal(result.laneTabs, 0);
      assert.equal(projectRequests(requests, "nowhere").length, 0,
        "the refused project issued a lane-scoped request");
    } finally {
      await page.close();
    }
  });

  test(`${pageName} keeps a valid project lane as a selectable tab`, async () => {
    const { page } = await preparedPage({ activeproj: PROJECT });
    try {
      await page.goto(`${origin}/${pageName}`, { waitUntil: "domcontentloaded" });
      await page.waitForFunction(project => activeProject === project, { timeout: 5000 }, PROJECT);
      const tabs = await page.evaluate(
        project => document.querySelectorAll(`#tabbar [data-project="${project}"]`).length, PROJECT);
      assert.ok(tabs > 0, "a valid project lane was not offered as a tab");
    } finally {
      await page.close();
    }
  });
}
