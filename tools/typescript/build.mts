// the build: every committed javascript output written from its typescript source,
// as manifest.json lists them, by the eraser (erase.mts). a page's inline scripts
// are written back between their own tags, in order, every other byte of the page
// left alone. nothing here runs when a board installs, updates or starts: the
// outputs are committed, and this keeps them equal to their sources.
//
//   node tools/typescript/build.mts                 write every output that differs
//   node tools/typescript/build.mts --check         write nothing; fail on any output that is
//                                                   not its source erased, or a page whose
//                                                   inline scripts differ in number
//   node tools/typescript/build.mts --compare <source> <commit>:<path>[#<n>]
//                                                   the source erased against a file (or a
//                                                   page's n-th inline script) as git holds it
//   node tools/typescript/build.mts --same-program <source> <commit>:<path>[#<n>]
//                                                   for a step that had to add parentheses:
//                                                   the erased source and that file are the
//                                                   same program, and which lines differ
//
// each run prints one JSON line. every tracked .js, .mjs or .cjs file and inline
// script that is neither an output nor vendored is listed as not yet converted;
// with "coverage": "strict" in the manifest each one is a problem, but for the files
// the manifest names as pending (a conversion waiting on a step that cannot run yet).
// a pending file that is converted or gone is a problem too, so the list only shrinks
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { eraseChecked, Refused, sameProgram } from "./erase.mts";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
export const MANIFEST = path.join(ROOT, "tools", "typescript", "manifest.json");

export type Manifest = {
  outputs: { source: string; output: string }[];
  pages: { page: string; regions: string[] }[];
  vendored: string[];
  coverage?: "report" | "strict";
  pending?: { why: string; files: string[] };
};

export type Result = {
  problems: string[];
  written: string[];
  outputs: number;
  regions: number;
  notConverted: string[];
  pending: number;
};

// a page's inline script elements in document order (a <script> with no src): the
// span of each one's text, between its > and its </script>
const SCRIPT = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
export function inlineScripts(page: string): { start: number; end: number }[] {
  const found: { start: number; end: number }[] = [];
  for (const m of page.matchAll(SCRIPT)) {
    if (/\bsrc\s*=/i.test(m[1])) continue;
    const start = (m.index ?? 0) + m[0].indexOf(">") + 1;
    found.push({ start, end: start + m[2].length });
  }
  return found;
}

const EXTENSIONS: Record<string, string> = { ".ts": ".js", ".cts": ".cjs", ".mts": ".mjs" };

export function readManifest(file: string = MANIFEST): Manifest {
  return JSON.parse(fs.readFileSync(file, "utf8")) as Manifest;
}

// the files git tracks under root, or null outside a git checkout
export function tracked(root: string): string[] | null {
  const done = spawnSync("git", ["-C", root, "ls-files", "-z"], { encoding: "utf8" });
  return done.status === 0 ? done.stdout.split("\0").filter(Boolean) : null;
}

function read(root: string, rel: string): string | null {
  try {
    return fs.readFileSync(path.join(root, rel), "utf8");
  } catch {
    return null;
  }
}

function erased(root: string, source: string, html: boolean, problems: string[]): string | null {
  const text = read(root, source);
  if (text === null) {
    problems.push(`${source}: the source is missing`);
    return null;
  }
  try {
    return eraseChecked(text, source, { html });
  } catch (e) {
    if (!(e instanceof Refused)) throw e;
    problems.push(e.message);
    return null;
  }
}

export function build(root: string, manifest: Manifest, { write, files }: { write: boolean; files: string[] | null }): Result {
  const problems: string[] = [];
  const written: string[] = [];
  const outputs = new Set<string>(), sources = new Set<string>();
  let regions = 0;
  const own = (rel: string, what: string) => {
    if (sources.has(rel) || outputs.has(rel)) problems.push(`${rel}: listed twice in the manifest (${what})`);
  };

  for (const { source, output } of manifest.outputs) {
    own(source, "source");
    own(output, "output");
    sources.add(source);
    outputs.add(output);
    const ext = path.extname(source);
    if (!(ext in EXTENSIONS) || source.endsWith(".d.ts")) {
      problems.push(`${source}: a source is a .ts, .cts or .mts file`);
      continue;
    }
    if (path.extname(output) !== EXTENSIONS[ext]) {
      problems.push(`${output}: the output of a ${ext} source ends in ${EXTENSIONS[ext]}`);
      continue;
    }
    const text = erased(root, source, false, problems);
    if (text === null) continue;
    const now = read(root, output);
    if (now === text) continue;
    if (write) {
      fs.mkdirSync(path.dirname(path.join(root, output)), { recursive: true });
      fs.writeFileSync(path.join(root, output), text);
      written.push(output);
    } else {
      problems.push(now === null ? `${output}: missing; run node tools/typescript/build.mts`
                                 : `${output}: is not ${source} erased; run node tools/typescript/build.mts, or put the change in the source`);
    }
  }

  for (const { page, regions: sourcesOfPage } of manifest.pages) {
    own(page, "page");
    outputs.add(page);
    const text = read(root, page);
    if (text === null) {
      problems.push(`${page}: the page is missing`);
      continue;
    }
    const spans = inlineScripts(text);
    if (spans.length !== sourcesOfPage.length) {
      problems.push(`${page}: has ${spans.length} inline scripts, the manifest names ${sourcesOfPage.length}`);
      continue;
    }
    let next = "", at = 0, differ = false;
    sourcesOfPage.forEach((source, i) => {
      own(source, "region");
      sources.add(source);
      regions++;
      const body = erased(root, source, true, problems);
      const span = spans[i];
      next += text.slice(at, span.start);
      at = span.end;
      if (body === null) {
        next += text.slice(span.start, span.end);
        return;
      }
      next += body;
      if (body !== text.slice(span.start, span.end)) {
        differ = true;
        if (!write) problems.push(`${page}: inline script ${i + 1} is not ${source} erased; run node tools/typescript/build.mts`);
      }
    });
    next += text.slice(at);
    if (write && differ) {
      fs.writeFileSync(path.join(root, page), next);
      written.push(page);
    }
  }

  // what is not yet converted: tracked javascript that is no output and not vendored,
  // and the inline scripts of pages the manifest does not name
  const notConverted: string[] = [];
  const vendored = new Set(manifest.vendored);
  for (const rel of files ?? []) {
    if (outputs.has(rel) || vendored.has(rel)) continue;
    if (/\.(js|mjs|cjs)$/.test(rel)) notConverted.push(rel);
    else if (rel.endsWith(".html")) {
      const page = read(root, rel);
      const count = page === null ? 0 : inlineScripts(page).length;
      for (let i = 1; i <= count; i++) notConverted.push(`${rel}#${i}`);
    }
  }
  const pending = new Set(manifest.pending?.files ?? []);
  if (manifest.coverage === "strict") {
    for (const rel of notConverted)
      if (!pending.has(rel)) problems.push(`${rel}: javascript with no typescript source`);
    if (files)
      for (const rel of pending)
        if (!notConverted.includes(rel)) problems.push(`${rel}: is pending in the manifest, but it is converted or gone; take it off the list`);
  }
  return { problems, written, outputs: manifest.outputs.length, regions, notConverted,
           pending: notConverted.filter(rel => pending.has(rel)).length };
}

// a file as git holds it at a commit
function gitShow(commit: string, rel: string): string {
  const shown = spawnSync("git", ["-C", ROOT, "show", `${commit}:${rel}`], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  if (shown.status !== 0) throw new Error(shown.stderr.trim());
  return shown.stdout;
}

// the text of <commit>:<path>, or of its n-th inline script with #<n>
function original(spec: string, show: typeof gitShow): string {
  const m = /^([^:]+):(.+?)(?:#(\d+))?$/.exec(spec);
  if (!m) throw new Error(`say <commit>:<path>[#<n>], not ${spec}`);
  const text = show(m[1], m[2]);
  if (!m[3]) return text;
  const spans = inlineScripts(text);
  const span = spans[Number(m[3]) - 1];
  if (!span) throw new Error(`${m[2]} at ${m[1]} has ${spans.length} inline scripts`);
  return text.slice(span.start, span.end);
}

export function sameAs(source: string, spec: string, show: typeof gitShow = gitShow): { same: boolean; at: string | null; lines: number[] } {
  const text = fs.readFileSync(path.resolve(ROOT, source), "utf8");
  return sameProgram(eraseChecked(text, source, { html: spec.includes("#") }), original(spec, show), source);
}

export function compare(source: string, spec: string, show: typeof gitShow = gitShow): { identical: boolean; [key: string]: unknown } {
  const text = fs.readFileSync(path.resolve(ROOT, source), "utf8");
  const out = eraseChecked(text, source, { html: spec.includes("#") });
  const want = original(spec, show);
  if (out === want) return { identical: true, lines: out.split("\n").length - 1 };
  const a = out.split("\n"), b = want.split("\n");
  const line = a.findIndex((l, i) => l !== b[i]);
  return { identical: false, line: line + 1, erased: a[line] ?? null, original: b[line] ?? null };
}

function main(argv: string[]): number {
  if (argv[0] === "--same-program") {
    const [, source, spec] = argv;
    try {
      const got = sameAs(source, spec);
      console.log(JSON.stringify({ "same-program": source, with: spec, ...got }));
      return got.same ? 0 : 1;
    } catch (e) {
      console.log(JSON.stringify({ "same-program": source, with: spec, error: (e as Error).message }));
      return 1;
    }
  }
  if (argv[0] === "--compare") {
    const [, source, spec] = argv;
    try {
      const got = compare(source, spec);
      console.log(JSON.stringify({ compare: source, with: spec, ...got }));
      return got.identical ? 0 : 1;
    } catch (e) {
      console.log(JSON.stringify({ compare: source, with: spec, error: (e as Error).message }));
      return 1;
    }
  }
  const write = !argv.includes("--check");
  const result = build(ROOT, readManifest(), { write, files: tracked(ROOT) });
  console.log(JSON.stringify({ build: write ? "write" : "check", ok: result.problems.length === 0, outputs: result.outputs,
                               regions: result.regions, written: result.written, problems: result.problems,
                               not_yet_converted: result.notConverted.length, pending: result.pending,
                               not_yet_converted_files: result.notConverted }));
  return result.problems.length ? 1 : 0;
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
