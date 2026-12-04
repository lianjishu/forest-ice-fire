import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const root = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig({
  root,
  resolve: {
    alias: {
      "@forest-ice-fire/shared": fileURLToPath(new URL("./shared/src/index.ts", import.meta.url)),
      "@forest-ice-fire/server": fileURLToPath(new URL("./server/src/app.ts", import.meta.url)),
      "@forest-ice-fire/client": fileURLToPath(new URL("./client/src/index.ts", import.meta.url))
    }
  },
  test: {
    include: [
      "shared/src/**/*.test.ts",
      "server/src/**/*.test.ts",
      "client/src/**/*.test.ts",
      "tests/**/*.test.ts"
    ],
    exclude: ["tests/e2e/**", "**/dist/**", "**/node_modules/**"],
    environment: "node",
    clearMocks: true,
    restoreMocks: true
  }
});
