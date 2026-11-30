import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";
import boundaries from "./scripts/eslint/boundaries.js";

const routeCall = "CallExpression[callee.type='MemberExpression'][callee.object.name='app'][callee.property.name=/^(get|post|put|patch|delete)$/]";

export default tseslint.config(
  { ignores: ["**/dist/**", "**/node_modules/**", "coverage/**", "e2e/.*/**", "**/.data/**", "apps/api/drizzle/**", "infra/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    plugins: { sierra: { rules: { boundaries } } },
    rules: {
      "sierra/boundaries": "error",
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrors: "none" }],
      // `{}` is used on purpose in the contract types ("no parameters", "no query").
      "@typescript-eslint/no-empty-object-type": "off",
      // The code states its intent with `!` and `as` where the compiler cannot follow; `any` stays visible in review.
      "@typescript-eslint/no-non-null-assertion": "off",
      "@typescript-eslint/no-explicit-any": "off",
    },
  },
  {
    // Node scripts in plain JavaScript: the compiler is not there to know the globals.
    files: ["**/*.{js,mjs}"],
    languageOptions: { globals: { process: "readonly", console: "readonly" } },
  },
  {
    files: ["apps/web/src/**/*.{ts,tsx}"],
    plugins: { "react-hooks": reactHooks },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "error",
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: "/(lib|core)/api$",
              importNames: ["api"],
              message: "Call the API through the typed clients (`useOrgApi()`, `rootApi`): they check the path, body and answer against packages/shared/src/contract.ts.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["apps/api/src/**/*.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: routeCall,
          message: "Register endpoints with `orgRoute(app, \"METHOD /path\", …)` or `rootRoute(…)`, so the handler is checked against packages/shared/src/contract.ts.",
        },
      ],
    },
  },
);
