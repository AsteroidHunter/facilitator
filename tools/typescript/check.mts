// the static gate, in order: the tools' own tests (the eraser's, the build's and the
// port's), the build's check (every output
// is its source erased), the type check of every project in the solution with
// typescript 7 (tsc -b tsconfig.json), and eslint, where an explicit any in product code
// must be one any-allowlist.json names (allow-any.mts). one JSON line per part, then
// {"ok": true} only when every part passed; the exit status says the same.
//
//   node tools/typescript/check.mts
//   node tools/typescript/check.mts --report   only the type-aware lint report, which
//                                              never fails (information for later work)
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { checkAny, type AllowedAny } from "./allow-any.mts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");
const BIN = path.join(HERE, "node_modules", ".bin");
// where the sources live; eslint reads the .ts, .cts and .mts files under each
const LINTED =["tools/typescript", "app/ts", "app/tests", "desktop/electron/ts", "desktop/electron/tests", "desktop/shared/ts",
               ".github/ts"];

type Part = { part: string; ok: boolean; [key: string]: unknown };

function run(command: string, args: string[]) {
  const done = spawnSync(command, args, { cwd: ROOT, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  return { status: done.status, out: (done.stdout ?? "") + (done.stderr ?? ""), stdout: done.stdout ?? "" };
}

function tests(): Part {
  const done = run(process.execPath, ["--test", "--test-reporter=tap", path.join(HERE, "erase.test.mts"), path.join(HERE, "build.test.mts"),
                                      path.join(HERE, "port.test.mts"), path.join(HERE, "allow-any.test.mts")]);
  const count = (key: string) => Number((new RegExp(`^# ${key} (\\d+)$`, "m").exec(done.out) ?? [])[1] ?? -1);
  return { part: "tools tests", ok: done.status === 0, pass: count("pass"), fail: count("fail"),
           failed: done.out.split("\n").filter(l => /^\s*not ok/.test(l)).map(l => l.trim()) };
}

function buildCheck(): Part {
  const done = run(process.execPath, [path.join(HERE, "build.mts"), "--check"]);
  let got: { outputs?: number; regions?: number; problems?: string[]; not_yet_converted?: number } = {};
  try { got = JSON.parse(done.stdout.trim().split("\n").pop() ?? "{}"); } catch { got = {}; }
  return { part: "build --check", ok: done.status === 0, outputs: got.outputs, regions: got.regions,
           problems: got.problems ?? [done.out.trim()], not_yet_converted: got.not_yet_converted };
}

// every project is checked afresh (--force): typescript 7's build info can keep a
// file's old result after a declaration file it reads has changed, in either
// direction, an error long fixed or one not yet seen
function typeCheck(): Part {
  const done = run(path.join(BIN, "tsc"), ["-b", "--force", "tsconfig.json", "--pretty", "false"]);
  const errors = done.out.split("\n").filter(l => /error TS\d+/.test(l));
  return { part: "tsc -b tsconfig.json", ok: done.status === 0 && errors.length === 0, errors: errors.length,
           first: errors.slice(0, 20), ...(done.status !== 0 && !errors.length ? { out: done.out.trim().slice(0, 2000) } : {}) };
}

type LintResult = { filePath: string; errorCount: number; warningCount: number;
                    messages: { ruleId: string | null; severity: number; line: number; message: string }[] };

// each explicit any eslint found (a warning in product code, off in tests), with the
// text of its line
function anysFound(results: LintResult[]) {
  return results.flatMap(r => r.messages.filter(m => m.ruleId === "@typescript-eslint/no-explicit-any").map(m => ({
    file: path.relative(ROOT, r.filePath), line: m.line, text: fs.readFileSync(r.filePath, "utf8").split("\n")[m.line - 1] ?? "",
  })));
}

// the config is typescript, which node loads by stripping its types, as it runs these
// tools; eslint does that when told to, and needs no loader of its own. with allowlist,
// each explicit any must be one any-allowlist.json names
function lint(config: string, name: string, allowlist: boolean): Part {
  const done = run(path.join(BIN, "eslint"), ["--flag", "unstable_native_nodejs_ts_config", "-c", path.join(HERE, config),
                                              "--no-error-on-unmatched-pattern", "--format", "json",
                                              ...LINTED.filter(dir => fs.existsSync(path.join(ROOT, dir)))]);
  let results: LintResult[] = [];
  try { results = JSON.parse(done.stdout); } catch { return { part: name, ok: false, out: done.out.trim().slice(0, 2000) }; }
  const errors = results.reduce((n, r) => n + r.errorCount, 0);
  const warnings = results.reduce((n, r) => n + r.warningCount, 0);
  const listed = results.flatMap(r => r.messages.map(m => `${path.relative(ROOT, r.filePath)}:${m.line} ${m.severity === 2 ? "error" : "warning"} ${m.ruleId ?? ""} ${m.message}`));
  const part: Part = { part: name, ok: errors === 0, files: results.length, errors, warnings,
                       first: listed.filter(l => l.includes(" error ")).slice(0, 20), warnings_listed: listed.filter(l => l.includes(" warning ")).slice(0, 50) };
  if (!allowlist) return part;
  const list: AllowedAny[] = JSON.parse(fs.readFileSync(path.join(HERE, "any-allowlist.json"), "utf8"));
  const anys = checkAny(anysFound(results), list);
  return { ...part, ok: part.ok && !anys.notAllowed.length && !anys.unused.length && !anys.noReason.length,
           any_allowed: anys.allowed, any_not_allowed: anys.notAllowed, allowlist_unused: anys.unused,
           allowlist_no_reason: anys.noReason };
}

function main(argv: string[]): number {
  if (argv.includes("--report")) {
    const part = lint("eslint.report.config.mts", "type-aware report (never fails)", false);
    console.log(JSON.stringify({ ...part, ok: true }));
    return 0;
  }
  let ok = true;
  for (const step of [tests, buildCheck, typeCheck, () => lint("eslint.config.mts", "eslint", true)]) {
    const part = step();
    ok = ok && part.ok;
    console.log(JSON.stringify(part));
  }
  console.log(JSON.stringify({ ok }));
  return ok ? 0 : 1;
}

process.exitCode = main(process.argv.slice(2));
