import { dirname } from "path";
import { fileURLToPath } from "url";
import { FlatCompat } from "@eslint/eslintrc";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const compat = new FlatCompat({
  baseDirectory: __dirname,
});

// Core logic walls (refactor M4); tests may read fixture files with Node modules.
const NO_NODE = { group: ["node:*", "fs", "fs/*", "path", "os", "crypto", "child_process", "stream", "url", "util", "zlib", "http", "https"], message: "src/core runs on phones too: no Node modules." };
const coreRules = (isTest) => ({
  // Core logic (refactor M4): src/core/ is plain TypeScript that a phone app can reuse as it is. No React, Next,
  // Supabase or Node modules, no browser globals; it imports only itself and the rules engine. React hooks and
  // server or browser-only helpers live in src/lib/, database calls in src/api/. Checked on its own by
  // `npm run typecheck:core` (tsconfig.core.json has no DOM types).
  files: isTest ? ["src/core/**/*.test.ts"] : ["src/core/**/*.ts"],
  rules: {
    "no-restricted-imports": [
      "error",
      {
        patterns: [
          { group: ["react", "react-*", "next", "next/*", "@supabase/*", "@vercel/*", "server-only", "client-only"], message: "src/core stays free of UI, server and database code." },
          ...(isTest ? [] : [NO_NODE]),
          { regex: "^@/(?!core(/|$)|lib/engine(/|$))", message: "src/core imports only src/core and the rules engine. Hooks belong in src/lib, database calls in src/api." },
        ],
      },
    ],
    "no-restricted-globals": [
      "error",
      ...["window", "document", "localStorage", "sessionStorage", "navigator", "location", "process", "Buffer"].map((name) => ({
        name,
        message: "src/core runs in the browser, on the server and in a phone app: pass this in from src/lib instead.",
      })),
    ],
  },
});

const eslintConfig = [
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  {
    rules: {
      // Card images and mana symbols load straight from Scryfall's CDN (CLAUDE.md). Next's <Image> would
      // re-host them through Vercel's image optimizer and use up the free-tier quota for no gain.
      "@next/next/no-img-element": "off",
    },
  },
  {
    // The rules engine (docs/engine-design.md): states are never changed in place, and the engine has no
    // React, Next, database or network code, so it runs the same in the browser, Node and Cloudflare.
    files: ["src/lib/engine/**/*.ts"],
    rules: {
      "no-param-reassign": ["error", { props: true }],
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            { group: ["react", "react-*", "next", "next/*", "@supabase/*", "server-only"], message: "The engine stays free of UI, server and database code." },
            { group: ["@/*", "!@/lib/engine", "!@/lib/engine/*"], message: "The engine imports only its own modules." },
          ],
        },
      ],
    },
  },
  {
    // Data API layer (refactor M3): src/api/ is the only code that talks to Supabase. Screens and lib code call
    // its feature modules (browserApi, serverApi, anonApi, adminApi); see src/api/README.md.
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/api/**", "src/middleware.ts", "src/lib/engine/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            { group: ["@supabase/*", "@/api/supabase", "@/api/supabase/*"], message: "Call Supabase through src/api/ (browserApi, serverApi, anonApi or adminApi)." },
          ],
        },
      ],
      "no-restricted-syntax": [
        "error",
        { selector: "CallExpression[callee.property.name='rpc']", message: "Database functions are called from src/api/ only." },
        {
          selector: "CallExpression[callee.property.name='from'][arguments.0.type='Literal']:not([callee.object.name=/^(Array|Buffer|Uint8Array)$/])",
          message: "Tables are read and written from src/api/ only.",
        },
      ],
    },
  },
  coreRules(false),
  coreRules(true),
  {
    // Playwright fixtures hand their value on through a callback named "use" by convention; it is not a React hook.
    files: ["e2e/**/*.ts"],
    rules: { "react-hooks/rules-of-hooks": "off", "no-empty-pattern": "off" },
  },
  {
    // CommonJS scripts (.cjs) can only load modules with require().
    files: ["**/*.cjs"],
    rules: { "@typescript-eslint/no-require-imports": "off" },
  },
  {
    ignores: [
      "node_modules/**",
      ".next/**",
      "out/**",
      "build/**",
      "next-env.d.ts",
    ],
  },
];

export default eslintConfig;
