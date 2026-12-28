import { configDefaults, defineConfig } from "vitest/config";
import { dataPackPlugin } from "./scripts/data-pack.mjs";

export default defineConfig({
  plugins: [dataPackPlugin()],
  test: {
    testTimeout: 60000,
    exclude: [...configDefaults.exclude, ".claude/worktrees/**"],
    globalSetup: ["./scripts/vitest-global-setup.ts"],
    // bridge-dds imports "./lib/dds" without an extension; inlining lets Vite resolve it under Node.
    server: { deps: { inline: ["bridge-dds"] } },
  },
});
