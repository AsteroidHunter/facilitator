// carrying a change made to the javascript elsewhere, a merge from another branch,
// into the typescript sources. for each manifest entry whose output, or a page's
// inline script, differs between the merge base and the other side: a three-way
// merge (git merge-file) of the output's text at the base, its text on the other
// side, and the source, written into the source. a page's inline scripts are matched
// by their order, so a page whose number of inline scripts changed, or whose scripts
// moved (a script of the base whose best match on the other side, by lines in common,
// is not the one at its own position), is named and left alone, for its scripts to be
// mapped to their sources by hand. a clean merge is then
// erased and compared with what arrived: a source that erases to exactly the other
// side's text is a faithful port. new javascript the other side added, and outputs it
// removed, are listed for the hand: a new file needs a source, and a gone one's
// source and manifest entry go too
//
//   node tools/typescript/port.mts --base <commit> --theirs <commit> [--dry]
//
// run during the merge (git merge --no-commit), before node tools/typescript/build.mts.
// one JSON line per entry, then a summary line; exits 0 when every merge was clean and
// nothing needs the hand, 1 otherwise
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { inlineScripts, readManifest, ROOT, type Manifest } from "./build.mts";
import { eraseChecked, Refused } from "./erase.mts";

// a file as git holds it at a commit, or null where that commit has none
export type Show = (commit: string, rel: string) => string | null;

function gitShow(commit: string, rel: string): string | null {
  const shown = spawnSync("git", ["-C", ROOT, "show", `${commit}:${rel}`], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  return shown.status === 0 ? shown.stdout : null;
}

// one entry to carry over: the source, the output (a page's region as page#n), and
// the output's text at the base and on the other side
export type Port = { source: string; output: string; base: string; theirs: string; html: boolean };
export type Plan = {
  ports: Port[];
  gone: { source: string; output: string }[];
  byHand: { page: string; regions: number; base: number; theirs: number; moved?: number[] }[];
};

// how many lines two texts have in common, each line counted as often as both hold it
function common(a: string, b: string): number {
  const held = new Map<string, number>();
  for (const line of a.split("\n")) held.set(line, (held.get(line) ?? 0) + 1);
  let n = 0;
  for (const line of b.split("\n")) {
    const left = held.get(line) ?? 0;
    if (left > 0) { held.set(line, left - 1); n++; }
  }
  return n;
}

// the 1-based positions of the base's scripts whose best match among the other side's
// scripts is not the one at the same position (a tie keeps the own position)
function movedScripts(was: string, now: string, a: { start: number; end: number }[], b: { start: number; end: number }[]): number[] {
  const moved: number[] = [];
  a.forEach((span, i) => {
    const text = was.slice(span.start, span.end);
    const own = common(text, now.slice(b[i].start, b[i].end));
    if (b.some((other, j) => j !== i && common(text, now.slice(other.start, other.end)) > own)) moved.push(i + 1);
  });
  return moved;
}

// what changed on the other side since the base, entry by entry
export function plan(manifest: Manifest, base: string, theirs: string, show: Show = gitShow): Plan {
  const out: Plan = { ports: [], gone: [], byHand: [] };
  for (const { source, output } of manifest.outputs) {
    const was = show(base, output);
    if (was === null) continue;   // ours alone: nothing came from the other side
    const now = show(theirs, output);
    if (now === null) out.gone.push({ source, output });
    else if (now !== was) out.ports.push({ source, output, base: was, theirs: now, html: false });
  }
  for (const { page, regions } of manifest.pages) {
    const was = show(base, page);
    if (was === null) continue;
    const now = show(theirs, page);
    if (now === null) {
      out.gone.push({ source: regions.join(" "), output: page });
      continue;
    }
    if (now === was) continue;
    const a = inlineScripts(was), b = inlineScripts(now);
    if (a.length !== regions.length || b.length !== regions.length) {
      out.byHand.push({ page, regions: regions.length, base: a.length, theirs: b.length });
      continue;
    }
    const moved = movedScripts(was, now, a, b);
    if (moved.length) {
      out.byHand.push({ page, regions: regions.length, base: a.length, theirs: b.length, moved });
      continue;
    }
    regions.forEach((source, i) => {
      const from = was.slice(a[i].start, a[i].end), to = now.slice(b[i].start, b[i].end);
      if (from !== to) out.ports.push({ source, output: `${page}#${i + 1}`, base: from, theirs: to, html: true });
    });
  }
  return out;
}

// ours with the change from base to theirs, by git merge-file, through three files
// in scratch; conflicts is how many hunks could not be merged, each left marked
export function merge(ours: string, base: string, theirs: string, scratch: string): { text: string; conflicts: number } {
  fs.mkdirSync(scratch, { recursive: true });
  const files = ["ours", "base", "theirs"].map(name => path.join(scratch, name));
  [ours, base, theirs].forEach((text, i) => fs.writeFileSync(files[i], text));
  try {
    const done = spawnSync("git", ["merge-file", "-p", "-L", "ours (typescript)", "-L", "base", "-L", "theirs", ...files],
                           { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
    // the number of conflicts, at most 127; anything else is git failing
    if (done.status === null || done.status > 127) throw new Error(`git merge-file failed: ${(done.stderr || "").trim()}`);
    return { text: done.stdout, conflicts: done.status };
  } finally {
    for (const file of files) fs.rmSync(file, { force: true });
  }
}

export type Result = {
  source: string;
  output: string;
  status: "clean" | "conflicts" | "missing source";
  conflicts?: number;
  // a clean merge erased: exactly the text that arrived, or where it first differs
  erasesToTheirs?: boolean;
  differs?: string;
};

// each entry of a plan merged into its source under root; written unless dry
export function port(root: string, p: Plan, { write, scratch }: { write: boolean; scratch: string }): Result[] {
  const results: Result[] = [];
  for (const entry of p.ports) {
    const file = path.join(root, entry.source);
    if (!fs.existsSync(file)) {
      results.push({ source: entry.source, output: entry.output, status: "missing source" });
      continue;
    }
    const merged = merge(fs.readFileSync(file, "utf8"), entry.base, entry.theirs, scratch);
    if (write) fs.writeFileSync(file, merged.text);
    if (merged.conflicts) {
      results.push({ source: entry.source, output: entry.output, status: "conflicts", conflicts: merged.conflicts });
      continue;
    }
    let erased: string | null = null, differs = "";
    try {
      erased = eraseChecked(merged.text, entry.source, { html: entry.html });
    } catch (e) {
      if (!(e instanceof Refused)) throw e;
      differs = e.message;
    }
    if (erased !== null && erased !== entry.theirs) {
      const a = erased.split("\n"), b = entry.theirs.split("\n");
      const line = a.findIndex((l, i) => l !== b[i]);
      differs = `line ${line + 1}: ${JSON.stringify(a[line] ?? null)} erased, ${JSON.stringify(b[line] ?? null)} arrived`;
    }
    results.push({ source: entry.source, output: entry.output, status: "clean", erasesToTheirs: erased === entry.theirs,
                   ...(differs ? { differs } : {}) });
  }
  return results;
}

// javascript the other side added that is neither an output nor vendored: each needs
// a source of its own
function added(base: string, theirs: string, manifest: Manifest): string[] {
  const done = spawnSync("git", ["-C", ROOT, "diff", "--name-only", "--diff-filter=A", base, theirs], { encoding: "utf8" });
  if (done.status !== 0) return [];
  const known = new Set([...manifest.outputs.map(o => o.output), ...manifest.vendored]);
  return done.stdout.split("\n").filter(rel => /\.(js|mjs|cjs)$/.test(rel) && !known.has(rel));
}

function main(argv: string[]): number {
  const value = (name: string) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
  const base = value("--base"), theirs = value("--theirs");
  if (!base || !theirs) {
    console.log(JSON.stringify({ error: "say --base <commit> --theirs <commit>" }));
    return 1;
  }
  const manifest = readManifest();
  const p = plan(manifest, base, theirs);
  const scratch = path.join(ROOT, "tools", "typescript", ".scratch", `port-${process.pid}`);
  let results: Result[];
  try {
    results = port(ROOT, p, { write: !argv.includes("--dry"), scratch });
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
  for (const r of results) console.log(JSON.stringify(r));
  for (const g of p.gone) console.log(JSON.stringify({ ...g, status: "gone on theirs" }));
  for (const h of p.byHand) console.log(JSON.stringify({ ...h, status: "map by hand" }));
  const fresh = added(base, theirs, manifest);
  const bad = results.filter(r => r.status !== "clean").length + p.byHand.length;
  console.log(JSON.stringify({ port: argv.includes("--dry") ? "dry" : "written", entries: results.length,
                               clean: results.filter(r => r.status === "clean").length,
                               erase_to_theirs: results.filter(r => r.erasesToTheirs).length,
                               conflicts: results.filter(r => r.status === "conflicts").length,
                               gone: p.gone.length, by_hand: p.byHand.length, new_javascript: fresh, ok: bad === 0 }));
  return bad === 0 ? 0 : 1;
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
