// lint for the typescript sources, run from the repository's top by check.mts with
// -c. typescript-eslint's recommended rules (correctness, no type information), no
// stylistic rules and no formatter: the code keeps its own style, and a fix would
// change the javascript a board runs, so --fix is never used on product code. an
// exception is made here by file, never by a comment in a code file
import { defineConfig } from "eslint/config";
import tseslint from "typescript-eslint";

// page scripts share one global scope: their top-level names are read by other scripts
const PAGE_SCRIPTS = ["app/ts/shared/**", "app/ts/pages/**", "app/ts/workers/**", "app/ts/parked/**",
                      "desktop/shared/ts/terminal/**", "desktop/shared/ts/probes/**",
                      "desktop/electron/ts/status/status.ts", "desktop/electron/ts/status/1-state.ts", "desktop/electron/ts/status/2-curtain.ts"];
const TESTS = ["app/tests/**", "desktop/electron/tests/**"];

export default defineConfig(
  { basePath: "../.." },
  // only typescript is linted here; javascript is either an output or not yet converted
  { ignores: ["**/node_modules/**", "**/*.js", "**/*.cjs", "**/*.mjs", "tools/typescript/.scratch/**"] },
  tseslint.configs.recommended,
  {
    rules: {
      "@typescript-eslint/ban-ts-comment": "error",
      // in product code, each one must be one any-allowlist.json names (check.mts)
      "@typescript-eslint/no-explicit-any": "warn",
      "@typescript-eslint/no-require-imports": "off",
      // catch (e) with e unused is the code's own way, as is an empty catch
      "@typescript-eslint/no-unused-vars": ["warn", { caughtErrors: "none" }],
      "no-undef": "off",
      "no-empty": "off",
      // a style rule only a change to the code could satisfy, and the code keeps its own
      "prefer-const": "off",
    },
  },
  { files: PAGE_SCRIPTS, rules: {
    "@typescript-eslint/no-unused-vars": "off",
    // style rules only a change to the page code could satisfy: a wrapper that hands
    // on its arguments (card-report.js's fetch), and a style read for its layout alone
    // (m.html's getComputedStyle(btn).opacity)
    "prefer-rest-params": "off",
    "@typescript-eslint/no-unused-expressions": "off",
  } },
  // a global that is a property of the global object is declared with var
  { files: ["**/*.d.ts"], rules: { "no-var": "off" } },
  // the board page's script for the music sign-in's window, and the parked right
  // toolbar's page script, keep their own var
  { files: ["app/ts/pages/board/3-spotify-return.ts", "app/ts/parked/right-toolbar-1.ts"], rules: { "no-var": "off" } },
  // tests type their fakes, sandboxes and page callbacks with any, and a fake's stored
  // listeners and callbacks with Function; and the names their
  // code leaves unused, its own `const self = this`, its fakes' `a && a()` calls and a
  // wrapped page method handing on its `arguments` are rules only a change to a test's
  // code could satisfy
  { files: TESTS, rules: { "@typescript-eslint/no-explicit-any": "off", "@typescript-eslint/no-unused-vars": "off",
                           "@typescript-eslint/no-this-alias": "off", "@typescript-eslint/no-unused-expressions": "off",
                           "@typescript-eslint/no-unsafe-function-type": "off", "prefer-rest-params": "off" } },
);
