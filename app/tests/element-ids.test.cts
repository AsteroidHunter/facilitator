// the pages' typescript sources say what an element is in two ways: a lookup by id
// asserted not null (document.getElementById("x")!) says the element is there, and a
// lookup that names the element's kind (document.getElementById<HTMLInputElement>("x"))
// says what it is when it is there. both are only true of the page the code runs in:
// for every literal id named in those two ways, in each source a page's project checks,
// that page's own markup (outside its scripts, styles, templates and comments) must
// have the element, of the kind named, or the element must be one the page's own code
// makes, listed below with what makes it. a source several pages load is held to each
const assert: typeof import("node:assert/strict") = require("node:assert/strict");
const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");
const { test }: typeof import("node:test") = require("node:test");

const ROOT: string = path.resolve(__dirname, "..", "..");

// each served page, the projects that check the code it runs, and the elements of its
// that its own code makes rather than its markup
type Page = { page: string; projects: string[]; made: Record<string, string> };
const FOLDER_PICKER_SHEET = "the folder picker's style sheet, a link folderPickerBundle adds on the first ask for a folder";
const PAGES: Page[] = [
  { page: "app/index.html", projects: ["app/ts/pages/board/tsconfig.json"], made: {
    fpsheet: FOLDER_PICKER_SHEET,
    graphsheet: "the link graph's style sheet, a link graphBundle adds the first time the graph opens",
    p3zoom: "the full-size picture's frame, which p3Layer makes before any picture can open",
  } },
  { page: "app/m.html", projects: ["app/ts/pages/phone/tsconfig.json", "app/ts/pages/phone/tsconfig.drawer.json"],
    made: { fpsheet: FOLDER_PICKER_SHEET } },
  { page: "app/onboarding.html", projects: ["app/ts/pages/onboarding/tsconfig.json"], made: { fpsheet: FOLDER_PICKER_SHEET } },
  { page: "app/page.html", projects: ["app/ts/pages/page/tsconfig.json"], made: { fpsheet: FOLDER_PICKER_SHEET } },
  { page: "app/m-gate.html", projects: ["app/ts/pages/gate/tsconfig.json"], made: {} },
];

// the tag a kind named in a lookup stands for; a kind of the pages' own (a role
// interface such as HomeSeat) or plain HTMLElement says nothing of the tag
const TAGS: Record<string, string> = {
  HTMLInputElement: "input", HTMLButtonElement: "button", HTMLLinkElement: "link", HTMLImageElement: "img",
  HTMLTextAreaElement: "textarea", HTMLSelectElement: "select", HTMLCanvasElement: "canvas", HTMLDialogElement: "dialog",
  HTMLAnchorElement: "a", HTMLFormElement: "form", HTMLIFrameElement: "iframe", HTMLVideoElement: "video",
  HTMLAudioElement: "audio", HTMLDivElement: "div", HTMLSpanElement: "span", HTMLLabelElement: "label",
};

// the ids of a page's own markup, each with its element's tag
function markupIds(html: string): Map<string, string> {
  const text = html.replace(/<!--[\s\S]*?-->/g, "").replace(/<script\b[\s\S]*?<\/script>/gi, "")
    .replace(/<style\b[\s\S]*?<\/style>/gi, "").replace(/<template\b[\s\S]*?<\/template>/gi, "");
  const ids = new Map<string, string>();
  for (const m of text.matchAll(/<([a-zA-Z][\w-]*)\b[^>]*?\sid\s*=\s*(?:"([^"]*)"|'([^']*)')/g))
    ids.set(m[2] ?? m[3], m[1].toLowerCase());
  return ids;
}

// the literal ids a source asserts or names the kind of, with their lines
type Named = { id: string; line: number; kind: string | null; asserted: boolean };
function namedIds(source: string): Named[] {
  const found: Named[] = [];
  const lookup = /getElementById(?:<([^()]*?)>)?\(\s*(["'`])([^"'`$]+)\2\s*\)(!)?/g;
  for (const m of source.matchAll(lookup)) {
    if (!m[1] && !m[4]) continue;
    found.push({ id: m[3], line: source.slice(0, m.index).split("\n").length, kind: m[1] ?? null, asserted: !!m[4] });
  }
  return found;
}

// the .ts sources a project checks
function sourcesOf(project: string): string[] {
  const text = fs.readFileSync(path.join(ROOT, project), "utf8").replace(/^\s*\/\/.*$/gm, "");
  const files: string[] = JSON.parse(text).files;
  return files.filter(f => f.endsWith(".ts") && !f.endsWith(".d.ts"))
    .map(f => path.relative(ROOT, path.resolve(ROOT, path.dirname(project), f)));
}

type Loaded = { page: string; html: string; sources: string[]; made: Record<string, string> };

// every named id its page cannot back, as "source:line id (page): why"
function problems(pages: Loaded[], read: (rel: string) => string): string[] {
  const out: string[] = [];
  for (const { page, html, sources, made } of pages) {
    const ids = markupIds(html);
    for (const source of sources)
      for (const { id, line, kind } of namedIds(read(source))) {
        const at = `${source}:${line} ${id} (${page})`;
        const tag = ids.get(id);
        if (tag === undefined) {
          if (!(id in made)) out.push(`${at}: not in the markup, and not listed as made by the page's code`);
        } else if (kind && TAGS[kind] && TAGS[kind] !== tag) {
          out.push(`${at}: named ${kind}, but the markup's element is <${tag}>`);
        }
      }
    // a listed element must still be one the code makes, and not one the markup has
    const code = sources.map(read).join("\n");
    for (const id of Object.keys(made)) {
      if (ids.has(id)) out.push(`${id} (${page}): listed as made by the code, but the markup has it`);
      const makes = new RegExp(`\\.id\\s*=\\s*["'\`]${id}["'\`]|\\bid\\s*=\\s*\\\\?["']${id}\\\\?["']|\\bid:\\s*["'\`]${id}["'\`]`);
      if (!makes.test(code)) out.push(`${id} (${page}): listed as made by the code, but no source of the page makes it`);
    }
  }
  return out;
}

const readSource = (rel: string): string => fs.readFileSync(path.join(ROOT, rel), "utf8");

function realPages(): Loaded[] {
  return PAGES.map(({ page, projects, made }) => ({
    page, made,
    html: fs.readFileSync(path.join(ROOT, page), "utf8"),
    sources: [...new Set(projects.flatMap(sourcesOf))],
  }));
}

test("every id a page's code asserts or names the kind of is an element of that page", () => {
  const pages = realPages();
  const named = pages.reduce((n, p) => n + p.sources.reduce((k, s) => k + namedIds(readSource(s)).length, 0), 0);
  assert.ok(named > 100, `only ${named} asserted or typed lookups found: the pattern no longer matches the sources`);
  assert.deepEqual(problems(pages, readSource), []);
});

test("an id taken out of a copy of a page's markup is reported", () => {
  const board = realPages().find(p => p.page === "app/index.html")!;
  const ids = markupIds(board.html);
  const pick = board.sources.flatMap(s => namedIds(readSource(s))).find(a => a.asserted && ids.has(a.id))!;
  const without = board.html.replace(new RegExp(`\\sid\\s*=\\s*"${pick.id}"`, "g"), "");
  const report = problems([{ ...board, html: without }], readSource);
  assert.ok(report.some(r => r.includes(` ${pick.id} (app/index.html): not in the markup`)), report.join("\n"));
});

test("a kind the markup's element is not is reported", () => {
  const page: Loaded = { page: "p.html", html: '<div id="a"></div><input id="b">', sources: ["s.ts"], made: {} };
  const report = problems([page], () => 'document.getElementById<HTMLInputElement>("a"); document.getElementById<HTMLInputElement>("b")!;');
  assert.deepEqual(report, ["s.ts:1 a (p.html): named HTMLInputElement, but the markup's element is <div>"]);
});

test("only a literal id asserted or typed counts, and only the page's own markup", () => {
  assert.deepEqual(namedIds('document.getElementById("a")!.x; document.getElementById("b").y;\n' +
                            'document.getElementById<HTMLInputElement>("c").value; document.getElementById(name)!;')
                     .map(a => `${a.id}:${a.line}:${a.kind}:${a.asserted}`), ["a:1:null:true", "c:2:HTMLInputElement:false"]);
  assert.deepEqual([...markupIds('<div id="a"><!-- <p id="b"> --><template><i id="c"></i></template>' +
                                 '<script>x = \'<b id="d">\'</script><span id=\'e\'></span>').entries()],
                   [["a", "div"], ["e", "span"]]);
});
