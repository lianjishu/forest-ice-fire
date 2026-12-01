import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  resolve: {
    alias: {
      "@forest-ice-fire/shared": fileURLToPath(new URL("../shared/src/index.ts", import.meta.url))
    }
  },
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    proxy: {
      "/socket.io": {
        target: "http://127.0.0.1:3000",
        ws: true
      }
    }
  },
  build: {
    target: "es2023",
    sourcemap: true
  }
});
