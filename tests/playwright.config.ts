import { defineConfig, devices } from "@playwright/test";

// Ports stay on the project defaults unless overridden, e.g. when the OS reserves the
// default range (Windows dynamic-port exclusions) and binding 3000 fails with EACCES.
const serverPort = process.env.FIF_SERVER_PORT ?? "3000";
const clientPort = process.env.FIF_CLIENT_PORT ?? "5173";
const serverUrl = `http://127.0.0.1:${serverPort}`;
const clientUrl = `http://127.0.0.1:${clientPort}`;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 2 : 0,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: clientUrl,
    // Trace screenshots force GPU ReadPixels on the page under test and cause 100-180 ms
    // main-thread stalls that desynchronise keyboard timing; DOM snapshots are enough.
    trace: { mode: "retain-on-failure", screenshots: false, snapshots: true, sources: false },
    screenshot: "only-on-failure"
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "firefox", use: { ...devices["Desktop Firefox"] } }
  ],
  webServer: [
    {
      command:
        "pnpm --filter @forest-ice-fire/shared build && pnpm --filter @forest-ice-fire/server dev",
      url: `${serverUrl}/healthz`,
      // FIF_E2E=1 raises the per-IP room create/join limits so repeat runs from 127.0.0.1
      // do not hit the production rate limit. Production never sets this variable.
      // CORS_ORIGINS must include this run's client origin: the server now enforces an
      // Origin allowlist on the WebSocket handshake, and .env's pinned 5273 would reject
      // a browser served on FIF_CLIENT_PORT. Playwright's env wins over .env.
      env: {
        PORT: serverPort,
        FIF_E2E: "1",
        CORS_ORIGINS: `${clientUrl},http://localhost:${clientPort}`
      },
      reuseExistingServer: !process.env.CI,
      timeout: 30_000
    },
    {
      // --bypass-lock: a stale vite from a previous session may hold the project-level vite
      // command lock and refuse a second dev server for this project. `pnpm exec vite`
      // forwards the flags verbatim (a `dev -- ...` form would pass a literal `--` to vite).
      command: `pnpm --filter @forest-ice-fire/client exec vite --port ${clientPort} --bypass-lock`,
      url: clientUrl,
      env: { VITE_SERVER_URL: serverUrl },
      reuseExistingServer: !process.env.CI,
      timeout: 30_000
    }
  ]
});
