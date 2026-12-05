// the type-aware lint report (check.mts --report): three rules about promises that
// need the type checker, read as information for later work. it never fails the
// gate, so each finding is a warning
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "eslint/config";
import tseslint from "typescript-eslint";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

export default defineConfig(
  { basePath: "../.." },
  { ignores: ["**/node_modules/**", "**/*.js", "**/*.cjs", "**/*.mjs", "**/*.d.ts", "tools/typescript/.scratch/**"] },
  {
    files: ["**/*.ts", "**/*.cts", "**/*.mts"],
    languageOptions: { parser: tseslint.parser, parserOptions: { projectService: true, tsconfigRootDir: ROOT } },
    plugins: { "@typescript-eslint": tseslint.plugin },
    rules: {
      "@typescript-eslint/no-floating-promises": "warn",
      "@typescript-eslint/no-misused-promises": "warn",
      "@typescript-eslint/await-thenable": "warn",
    },
  },
);
