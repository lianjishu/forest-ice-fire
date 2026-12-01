import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const clientRoot = fileURLToPath(new URL("..", import.meta.url));

export default defineConfig({
  root: clientRoot,
  resolve: {
    alias: {
      "@forest-ice-fire/shared": fileURLToPath(new URL("../shared/src/index.ts", import.meta.url))
    }
  },
  test: {
    include: ["client/src/**/*.test.ts"],
    environment: "node",
    clearMocks: true,
    restoreMocks: true
  }
});
