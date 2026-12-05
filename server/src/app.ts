import type { IncomingMessage } from "node:http";
import Fastify from "fastify";
import { Server as SocketIoServer } from "socket.io";
import {
  PROTOCOL_VERSION,
  type ClientToServerEvents,
  type ServerToClientEvents
} from "@forest-ice-fire/shared";
import { loadServerConfig, type ServerConfig } from "./config.js";
import { installNetwork, type NetworkOptions } from "./net/handler.js";
import { createLogger } from "./net/logging.js";

export interface GameServer {
  app: ReturnType<typeof Fastify>;
  io: SocketIoServer<ClientToServerEvents, ServerToClientEvents>;
  config: ServerConfig;
  cleanup: () => void;
}

export function createGameServer(
  config = loadServerConfig(),
  networkOptions: NetworkOptions = {}
): GameServer {
  const app = Fastify({
    logger: {
      level: config.logLevel
    }
  });

  app.get("/healthz", async () => ({ status: "ok" }));
  app.get("/readyz", async () => ({ status: "ready", protocolVersion: PROTOCOL_VERSION }));

  /**
   * `cors.origin` only covers HTTP long-polling/CORS preflight, not the
   * WebSocket upgrade handshake. An explicit `allowRequest` is required so a
   * browser page from another origin cannot open a WebSocket. An empty
   * allowlist keeps the permissive local-development default.
   */
  const allowedOrigins = new Set(config.corsOrigins);
  const allowRequest =
    config.corsOrigins.length === 0
      ? undefined
      : (req: IncomingMessage, callback: (err: string | null, ok: boolean) => void): void => {
          const origin = req.headers.origin;
          if (typeof origin === "string" && allowedOrigins.has(origin)) {
            callback(null, true);
            return;
          }
          app.log.warn({ event: "connect", reason: "origin-rejected" }, "connection rejected");
          callback("origin not allowed", false);
        };

  const io = new SocketIoServer<ClientToServerEvents, ServerToClientEvents>(app.server, {
    transports: ["websocket"],
    maxHttpBufferSize: 16 * 1024,
    cors: {
      origin: config.corsOrigins,
      credentials: false
    },
    ...(allowRequest ? { allowRequest } : {})
  });

  const cleanup = installNetwork(io, {
    ...networkOptions,
    trustProxy: config.trustProxy,
    logger: networkOptions.logger ?? createLogger(app.log)
  });

  return { app, io, config, cleanup };
}
