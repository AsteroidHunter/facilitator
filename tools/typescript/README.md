# tools/typescript: the TypeScript sources and their JavaScript

The code is written in TypeScript, and the JavaScript the board, the phone and the
Mac app run is that TypeScript with its types deleted. Nothing else changes: no
reformatting, no `"use strict"`, no module rewriting, no source maps. A file that only
gained types erases back to exactly the JavaScript it was written from.

The JavaScript is committed beside the sources, at the paths it has always had. An
install, `facilitator update`, the board's server, the app's build and the Python
tests read the committed JavaScript and need neither Node nor TypeScript. These tools
are for whoever edits the code.

## Setting up

The Node release pinned in `app/agent_operator/node.json`, which runs `.ts`, `.cts` and
`.mts` files directly. You need no Node of your own: `./facilitator node`, `npm` and `npx`
download that release into `data/build-node` the first time (nodejs.org only, its SHA-256
checked) and run it, and nothing here uses a Node on your PATH. Run the commands below
through them.

    ./facilitator npm --prefix tools/typescript ci --ignore-scripts --no-audit --no-fund

The versions are pinned in `package.json` and its lockfile:

| Package | Use |
| --- | --- |
| `@typescript/native` (TypeScript 7, `tsc`) | the type checker |
| `typescript` (`@typescript/typescript6`, TypeScript 6's API, `tsc6`) | the eraser's parser and typescript-eslint, since TypeScript 7 has no programmatic API yet |
| `amaro` (Node's own type stripper) | a second, independent check of every erased file |
| `eslint`, `typescript-eslint` | lint |
| `@types/node` | the tools and the board's tests |

One package is held by an override in `package.json`: typescript-eslint's
`@typescript-eslint/typescript-estree` gets `minimatch` 11, past the advisory on
minimatch 10 (GHSA-g3hv-75wg-m249). typescript-eslint 8.73.0 asks for minimatch 11
itself, but it also wants a nightly TypeScript 7.1 as `@typescript/native`, so it stays
at 8.72.2. Drop the override when typescript-eslint next moves.

## Editing a file

1. Edit the `.ts` source, never its JavaScript output.
2. `./facilitator node tools/typescript/build.mts` writes every output that changed.
3. `./facilitator node tools/typescript/check.mts` runs the gate (below). It must end `{"ok": true}`.
4. Commit the source and its output together.

`app/tests/typescript-output.test.cts` runs the build's check with the board's own
tests, so a source changed without its output, or an output changed without its
source, fails there. The type checker never sees inside a string, so
`desktop/electron/tests/unit/page-code.test.cts` checks that the page code the app
holds as text (its refit and lane scripts, and the shared probes) parses.

## The commands

| Command | What it does |
| --- | --- |
| `node tools/typescript/build.mts` | writes every output from its source, as `manifest.json` lists them |
| `node tools/typescript/build.mts --check` | writes nothing; fails on every output that is not its source erased, every page whose inline scripts differ in number from the manifest, and every tracked JavaScript file or inline script with no source, but those the manifest lists as pending (below) |
| `node tools/typescript/build.mts --compare <source> <commit>:<path>[#<n>]` | the source erased, against a file (or the n-th inline script of a page) as git holds it |
| `node tools/typescript/build.mts --same-program <source> <commit>:<path>[#<n>]` | for the rare step that had to add parentheses: the source erased and that file are the same program once parentheses are unwrapped, and the lines that differ |
| `node tools/typescript/check.mts` | the gate: the tools' tests, `build.mts --check`, `tsc -b tsconfig.json` with TypeScript 7, and ESLint, where each explicit `any` in product code must be one `any-allowlist.json` names (below); one JSON line each, then `{"ok": true}` |
| `node tools/typescript/check.mts --report` | a type-aware lint report about promises, for information; it never fails |
| `node tools/typescript/port.mts --base <commit> --theirs <commit>` | carries the other side's changes to outputs and page scripts into their sources (below) |

## Where things are

`manifest.json` lists every source with its output, every page with its inline
script sources in order, the vendored files, which are never converted, and the files
still pending (below).

| Source | Output |
| --- | --- |
| `app/ts/shared/<name>.ts` | `app/<name>.js` |
| `app/ts/workers/sw.ts`, `m-sw.ts` | `app/sw.js`, `app/m-sw.js` |
| `app/ts/pages/<page>/<n>-<name>.ts` | the n-th inline script of the page, written between its own tags |
| `desktop/electron/ts/**/*.ts` | `desktop/electron/src/**/*.js` |
| `desktop/electron/ts/scripts/*.mts`, `ts/measure/hook.mts` | `desktop/electron/scripts/*.mjs`, `measure/hook.mjs` |
| `desktop/shared/ts/terminal/*.ts`, `ts/probes/*.ts` | `desktop/shared/terminal/*.js`, `probes/*.js` |
| `app/ts/tools/probe3.ts` | `app/probe3.js`, a manual tool that is never run here (it starts Chrome) |
| `app/ts/parked/*.ts` | `app/parked/*.js`, and `right-toolbar-1.ts` the inline script of `app/parked/right-toolbar.html` |
| `.github/ts/workflows/*.cts` | `.github/workflows/*.cjs` |
| `*/types/*.d.ts` | (types only, no output) |
| `app/tests/*.cts`, `*.mts`; `desktop/electron/tests/unit/*.cts` | (none: Node runs them as they are) |

A page's inline script source holds exactly the text between the script's `>` and
`</script>`: a block script starts with an empty line, so line N of the source is the
script tag's line plus N minus 1 in the page.

Each part of the code has its own project (`tsconfig.*.json`), and the solution
`tsconfig.json` at the repository's top references them all. Electron's own types
and its `@types/node` come from `desktop/electron/node_modules`; nothing is added to
the app's `package.json`.

## Every JavaScript file has a source

`build.mts --check` fails on a tracked `.js`, `.mjs` or `.cjs` file, or a page's inline
script, that is neither an output in `manifest.json` nor one of its vendored files. A
new file gets a source and a manifest entry, and so does one that arrives with a merge
(Porting, below). The manifest may carry a `pending` list naming the files whose
conversion waits on a step that cannot run yet, with why; it has none today. A pending
file that is converted or removed must come off the list, or the check fails.

## Explicit any

Tests may type their fakes and sandboxes with `any`. In product code each explicit
`any` must be one `any-allowlist.json` names: its file, a piece of its line, and why.
The gate fails on an `any` the list does not name, on an entry nothing matches any
more and on an entry with no reason (`allow-any.mts`).

## The conventions that make deleting the types give back the JavaScript

1. Add type syntax only. Never change, move or reformat the code's own characters.
2. Put an annotation right after what it annotates, in the file's own spacing:
   `function apply(state: BoardState){` where the JavaScript reads
   `function apply(state){`.
3. Never add parentheses. A bare arrow parameter `x => ...` takes its type from where
   it is passed or from the variable it is assigned to (`const f: (x: X) => Y = x => ...`).
4. Named types live in declaration files (`*.d.ts`), not in code files. Two lines are
   the exception, and each is deleted whole: the `export type Api = ...` line that ends
   a CommonJS module, and `declare` fields at the top of a class.
5. Keep every annotation on its line; a type that needs several lines gets a name in
   a declaration file.
6. Add or change no comment in a code file when only types change: comments are part
   of the JavaScript. Notes about types belong in the declaration files.
7. No `@ts-ignore`, `@ts-expect-error` or `@ts-nocheck`, and no `eslint-disable`
   comments: they are comments too, and they hide errors. An exception goes in
   `eslint.config.mts`, by file.
8. Only erasable syntax: no enums, no namespaces with code, no parameter properties,
   no `import =` or `export =`, no `<T>x` casts, no decorators, no `abstract`.

The eraser (`erase.mts`) deletes annotations, the `?` of optional parameters, `!`,
`as T`, `satisfies T`, type parameters and type arguments, `this` parameters,
`implements` clauses, `public`, `private`, `protected`, `readonly` and `override`,
and the two whole lines above. It refuses everything else that is not JavaScript and
says where. Each erased file is then checked: it parses as JavaScript, its tokens
equal amaro's strip-only output, its syntax tree equals the source's with the types
left out (so a deleted line can never join two lines into one statement), and an
inline script holds no `</script`.

A CommonJS module ends with its exports checked against its type, and is required
with that type:

    module.exports = { parseState, chooseBounds } satisfies Api;
    export type Api = { parseState: typeof parseState; chooseBounds: typeof chooseBounds };

    const { chooseBounds }: import("./window-state").Api = require("./window-state");

## Strictness

Each project sits at one of four levels, set in its `tsconfig`:

| Level | Adds |
| --- | --- |
| L0 | `strict: false`, `noImplicitAny: false` |
| L1 | `noImplicitAny`, `noImplicitThis` |
| L2 | `strictNullChecks` |
| L3 | `strict: true` with `useUnknownInCatchVariables: false`, and `noImplicitOverride` |

Every project is at L3. A new project starts at L0 with its `.next.json` beside it,
holding the next level's flags, whose errors are what the next step fixes; it rises
one level at a time, and the file goes at L3. A project that includes another's files
sits at that project's level or below.

## Porting a change made to the JavaScript elsewhere

A change that arrives as JavaScript (a merge from another branch) changes an output.
It is carried into the source by a three-way merge of the output's text before the
change, the text after it, and the TypeScript source (`git merge-file`), keeping the
change exactly and putting the types back on it. Then `node tools/typescript/build.mts`
must leave the merged output unchanged: that proves the source erases to exactly the
change that arrived.

`tools/typescript/port.mts` does the merges:

1. `git merge --no-commit <branch>`, and note the merge base: `git merge-base HEAD <branch>`.
2. `node tools/typescript/port.mts --base <merge base> --theirs <branch>` merges each
   changed output, and each changed inline script of a page (matched by its order),
   into its source, and prints one line per entry: clean or conflicting, and for a
   clean one whether the source now erases to exactly what arrived. `--dry` writes
   nothing.
3. A conflict is a line the other side changed that the source had typed, or one next
   to it: keep the other side's code exactly, then put the types back on it.
4. A page whose number of inline scripts changed is named and left alone: map its
   scripts to their sources by hand, adding or removing region files. A new JavaScript
   file the other side added gets a source of its own and a manifest entry; an output
   it removed loses both.
5. `node tools/typescript/build.mts`, then `node tools/typescript/check.mts`. `git diff`
   must show no output changed by the build.
