import { fileURLToPath } from "node:url";
import { defineConfig, loadEnv } from "vite";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));

export default defineConfig(({ mode }) => {
  // Read the repository-root .env so one file configures both packages.
  // Values already present in process.env win over the file.
  const env = loadEnv(mode, repoRoot, "");
  const clientPort = Number(env.CLIENT_PORT ?? 5173);
  const serverUrl = env.VITE_SERVER_URL ?? "http://127.0.0.1:3000";

  return {
    root: fileURLToPath(new URL(".", import.meta.url)),
    // Load .env from the repository root so VITE_SERVER_URL reaches import.meta.env.
    envDir: repoRoot,
    resolve: {
      alias: {
        "@forest-ice-fire/shared": fileURLToPath(new URL("../shared/src/index.ts", import.meta.url))
      }
    },
    server: {
      host: "127.0.0.1",
      port: clientPort,
      strictPort: true,
      proxy: {
        "/socket.io": {
          target: serverUrl,
          ws: true
        }
      }
    },
    build: {
      target: "es2023",
      sourcemap: true
      // Vite's default build entry is the root `index.html` only; it does not glob other HTML files.
      // `art-preview.html` is therefore served by `vite dev` from disk but never enters the
      // production bundle. Verified by asserting dist/ has no art-preview.html after a build.
    }
  };
});
