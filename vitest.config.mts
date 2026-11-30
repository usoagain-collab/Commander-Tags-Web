import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    // Same "@/..." shortcut as tsconfig.json, so modules that use it can be tested.
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    // e2e/ holds Playwright browser tests (npm run e2e), which vitest can't run.
    exclude: [...configDefaults.exclude, "e2e/**"],
  },
});
