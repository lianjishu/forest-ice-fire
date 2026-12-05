import { createGameServer } from "./app.js";
import { loadServerConfig } from "./config.js";
import { loadRepoEnv } from "./env.js";

loadRepoEnv();

/**
 * Playwright opens several rooms from 127.0.0.1 within one minute, which the production
 * per-IP limits are designed to reject. `tests/playwright.config.ts` sets FIF_E2E=1 for the
 * server it launches; the default (unset or any other value) leaves production untouched.
 */
const networkOptions = process.env.FIF_E2E === "1" ? { roomRateLimitScale: 1000 } : {};

const server = createGameServer(loadServerConfig(), networkOptions);

try {
  await server.app.listen({ host: server.config.host, port: server.config.port });
} catch (error) {
  server.app.log.error(error);
  server.cleanup();
  await server.io.close();
  await server.app.close();
  process.exitCode = 1;
}

async function shutdown(signal: string): Promise<void> {
  server.app.log.info({ signal }, "shutting down");
  server.cleanup();
  await server.io.close();
  await server.app.close();
}

process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));
