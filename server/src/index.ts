import { createGameServer } from "./app.js";
import { loadRepoEnv } from "./env.js";

loadRepoEnv();

const server = createGameServer();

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
