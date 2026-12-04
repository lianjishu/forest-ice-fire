import Fastify from "fastify";
import { Server as SocketIoServer } from "socket.io";
import {
  PROTOCOL_VERSION,
  type ClientToServerEvents,
  type ServerToClientEvents
} from "@forest-ice-fire/shared";
import { loadServerConfig, type ServerConfig } from "./config.js";
import { installNetwork, type NetworkOptions } from "./net/handler.js";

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

  const io = new SocketIoServer<ClientToServerEvents, ServerToClientEvents>(app.server, {
    transports: ["websocket"],
    maxHttpBufferSize: 16 * 1024,
    cors: {
      origin: config.corsOrigins,
      credentials: false
    }
  });

  const cleanup = installNetwork(io, networkOptions);

  return { app, io, config, cleanup };
}
