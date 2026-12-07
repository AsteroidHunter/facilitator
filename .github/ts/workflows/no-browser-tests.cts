// Print the test files in app/tests that need no browser, one path per line
// from the top of the checkout, for .github/workflows/tests.yml.
//
//   node .github/workflows/no-browser-tests.cjs node         *.test.cjs, *.test.mjs, *.test.cts and *.test.mts
//   node .github/workflows/no-browser-tests.cjs python       test_*.py
//   node .github/workflows/no-browser-tests.cjs python 2/3   the second of three parts of them
//
// A file needs a browser when it loads puppeteer-core, names port 9222 (the
// shared background Chrome the CDP tests connect to), or loads a helper beside
// it in app/tests that does, followed through helpers of helpers. The choice
// is made from what each file contains, so a new test is picked up, or left
// out, without anyone editing a list.
//
// The parts are for jobs that run side by side, each under the job's time
// limit. Every file is in exactly one part, and the parts take about the same
// time by the seconds each file took on GitHub's runner, which
// test-times.json beside this file keeps; a file it does not name counts as
// the average of those it does. Those seconds only even the parts out, so a
// file missing from them still runs. To take them again from a finished run:
//
//   gh run view <run id> --log | node .github/workflows/no-browser-tests.cjs times > .github/workflows/test-times.json

const fs: typeof import("node:fs") = require("node:fs");
const path: typeof import("node:path") = require("node:path");

const TOP = path.join(__dirname, "..", "..");
const TESTS = path.join(TOP, "app", "tests");
const TIMES = path.join(__dirname, "test-times.json");
const BROWSER = /require\(\s*["']puppeteer-core["']\s*\)|from\s*["']puppeteer-core["']|import\(\s*["']puppeteer-core["']\s*\)|\b9222\b/;
const LOCAL = /(?:require\(|import\(|from)\s*["']\.\/([^"']+)["']/g;
const KINDS: Record<string, (name: string) => boolean> = {
  node: (name) => /\.test\.(cjs|mjs|cts|mts)$/.test(name),
  python: (name) => /^test_.*\.py$/.test(name),
};
const USAGE = "usage: node .github/workflows/no-browser-tests.cjs node|python [part/parts], or times with a run's log on its input";

const files = new Set(fs.readdirSync(TESTS).filter((name) => /\.(cjs|mjs|cts|mts|js|py)$/.test(name)));

// The chosen files of one kind, sorted, each as its path from the top of the checkout.
function chosen(kind: (name: string) => boolean): string[] {
  const text = new Map([...files].map((name) => [name, fs.readFileSync(path.join(TESTS, name), "utf8")]));
  // the helpers each file loads with require("./x"), import("./x") or from "./x"
  const loads = new Map([...files].map((name) => [name,
    [...text.get(name)!.matchAll(LOCAL)]
      .map((match) => [match[1], `${match[1]}.cjs`, `${match[1]}.js`, `${match[1]}.mjs`, `${match[1]}.cts`, `${match[1]}.mts`]
        .find((n) => files.has(n)))
      .filter(Boolean) as string[]]));

  // Start from the files that use a browser themselves, then add every file that
  // loads one of them until nothing more is added.
  const browser = new Set([...files].filter((name) => BROWSER.test(text.get(name)!)));
  for (let grew = true; grew;) {
    grew = false;
    for (const [name, helpers] of loads) {
      if (!browser.has(name) && helpers.some((helper) => browser.has(helper))) {
        browser.add(name);
        grew = true;
      }
    }
  }
  return [...files].filter(kind).sort().filter((name) => !browser.has(name)).map((name) => path.posix.join("app", "tests", name));
}

// The seconds test-times.json keeps for each file, none when it is not there.
function times(): Record<string, number> {
  try {
    return JSON.parse(fs.readFileSync(TIMES, "utf8"));
  } catch {
    return {};
  }
}

// Part number which of parts: the longest file first, each into the part with the least time so far.
function part(paths: string[], which: number, parts: number): string[] {
  const kept = times();
  const known = paths.filter((name) => typeof kept[name] === "number");
  const usual = known.length ? known.reduce((sum, name) => sum + kept[name], 0) / known.length : 1;
  const cost = (name: string): number => (typeof kept[name] === "number" ? kept[name] : usual);
  const load: number[] = new Array(parts).fill(0);
  const mine: string[] = [];
  for (const name of [...paths].sort((a, b) => cost(b) - cost(a) || (a < b ? -1 : 1))) {
    const least = load.indexOf(Math.min(...load));
    load[least] += cost(name);
    if (least === which - 1) mine.push(name);
  }
  return mine.sort();
}

// The seconds each test file took in a run's log (gh run view --log): from its ##[group] line
// to its ##[endgroup], in each job. A file a cancelled job never finished is not there.
function measured(log: string): Record<string, number> {
  const took: Record<string, number> = {};
  const open = new Map<string, { name: string; at: number }>();
  for (const line of log.split("\n")) {
    const fields = line.split("\t");
    const found = /^\uFEFF?(\d{4}-\d\d-\d\dT[\d:.]+Z) ##\[(group|endgroup)\](.*)$/.exec(fields.slice(2).join("\t"));
    if (!found) continue;
    const job = fields[0];
    const at = Date.parse(found[1]);
    const name = found[3].trim();
    if (found[2] === "group" && /^(app\/)?tests\/[^/\s]+$/.test(name)) {
      open.set(job, { name: name.startsWith("app/") ? name : `app/${name}`, at });
    } else if (found[2] === "endgroup" && open.has(job)) {
      const started = open.get(job)!;
      took[started.name] = Math.round((at - started.at) / 100) / 10;
      open.delete(job);
    }
  }
  return took;
}

const [what, split] = process.argv.slice(2);
if (what === "times") {
  // the seconds the run measured, for the files that are still chosen
  const now = measured(fs.readFileSync(0, "utf8"));
  const still = new Set([...chosen(KINDS.node), ...chosen(KINDS.python)]);
  console.log(JSON.stringify(Object.fromEntries(Object.keys(now).filter((name) => still.has(name)).sort()
    .map((name) => [name, now[name]])), null, 2));
} else {
  const kind = KINDS[what];
  const parts = /^(\d+)\/(\d+)$/.exec(split ?? "1/1");
  if (!kind || !parts || +parts[1] < 1 || +parts[1] > +parts[2]) {
    console.error(USAGE);
    process.exit(2);
  }
  for (const name of part(chosen(kind), +parts[1], +parts[2])) console.log(name);
}
