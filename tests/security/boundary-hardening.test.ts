import { request as httpRequest } from "node:http";
import { io, type Socket } from "socket.io-client";
import { afterEach, describe, expect, it } from "vitest";
import { createGameServer, type GameServer } from "@forest-ice-fire/server";
import {
  PROTOCOL_VERSION,
  type ClientToServerEvents,
  type ServerEventName,
  type ServerEventPayloads,
  type ServerToClientEvents
} from "@forest-ice-fire/shared";

type ClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

interface LogRecord {
  level: string;
  message: string;
  fields: Record<string, unknown>;
}

interface FakeLogger {
  log(level: string, message: string, fields: Record<string, unknown>): void;
}

class RoomClock {
  time = 1_000;

  now(): number {
    return this.time;
  }

  advance(ms: number): void {
    this.time += ms;
  }
}

const activeClients: ClientSocket[] = [];
let activeServer: GameServer | undefined;

afterEach(async () => {
  for (const client of activeClients.splice(0)) client.disconnect();
  activeServer?.cleanup();
  await activeServer?.io.close();
  await activeServer?.app.close();
  activeServer = undefined;
});

function nextEvent<K extends ServerEventName>(
  socket: ClientSocket,
  event: K,
  timeoutMs = 5_000
): Promise<ServerEventPayloads[K]> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, listener);
      reject(new Error(`Timed out waiting for ${event}`));
    }, timeoutMs);
    const listener = (payload: ServerEventPayloads[K]) => {
      clearTimeout(timer);
      socket.off(event, listener);
      resolve(payload);
    };
    socket.on(event, listener);
  });
}

function connectError(socket: ClientSocket, timeoutMs = 5_000): Promise<Error> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off("connect_error", listener);
      reject(new Error("Timed out waiting for connect_error"));
    }, timeoutMs);
    const listener = (error: Error) => {
      clearTimeout(timer);
      socket.off("connect_error", listener);
      resolve(error);
    };
    socket.on("connect_error", listener);
  });
}

/**
 * Perform the Engine.IO WebSocket handshake over plain HTTP and report the
 * status code. `allowRequest` rejection is a 403 before any WebSocket upgrade.
 */
function handshakeStatus(address: string, origin?: string): Promise<number> {
  const url = new URL("/socket.io/?EIO=4&transport=websocket", address);
  return new Promise((resolve, reject) => {
    const req = httpRequest(url, {
      method: "GET",
      headers: {
        Connection: "Upgrade",
        Upgrade: "websocket",
        "Sec-WebSocket-Version": "13",
        // RFC 6455 example nonce; any 16-byte base64 value is accepted.
        "Sec-WebSocket-Key": "dGhlIHNhbXBsZSBub25jZQ==",
        ...(origin ? { Origin: origin } : {})
      }
    });
    // A successful upgrade never produces a normal response.
    req.on("upgrade", (_res, socket) => {
      socket.destroy();
      resolve(101);
    });
    req.on("response", (res) => {
      res.resume();
      resolve(res.statusCode ?? 0);
    });
    req.on("error", reject);
    req.end();
  });
}

async function startServer(options: {
  corsOrigins?: string[];
  clock?: RoomClock;
  logger?: FakeLogger;
  trustProxy?: boolean;
}): Promise<string> {
  activeServer = createGameServer(
    {
      host: "127.0.0.1",
      port: 0,
      corsOrigins: options.corsOrigins ?? [],
      logLevel: "silent",
      trustProxy: options.trustProxy ?? false
    },
    {
      ...(options.clock ? { clock: options.clock } : {}),
      ...(options.logger ? { logger: options.logger } : {})
    }
  );
  return activeServer.app.listen({ host: "127.0.0.1", port: 0 });
}

async function connect(address: string, extraHeaders?: Record<string, string>) {
  const socket = io(address, {
    transports: ["websocket"],
    reconnection: false,
    ...(extraHeaders ? { extraHeaders } : {})
  });
  activeClients.push(socket);
  await nextEvent(socket, "protocol:hello");
  return socket;
}

async function createRoom(socket: ClientSocket, name = "Host") {
  const statePromise = nextEvent(socket, "room:state");
  const credentialsPromise = nextEvent(socket, "room:credentials");
  socket.emit("room:create", {
    protocolVersion: PROTOCOL_VERSION,
    displayName: name,
    preferredElement: "fire"
  });
  const [state, credentials] = await Promise.all([statePromise, credentialsPromise]);
  return { state, credentials };
}

// Engine.IO's upgrade path reports a rejected `allowRequest` as 400
// (`abortUpgrade` hardcodes it); 403 is only used on the disabled polling path.
const REJECTED_HANDSHAKE_STATUS = 400;

describe("origin allowlist", () => {
  it("rejects a WebSocket handshake from a disallowed Origin", async () => {
    const address = await startServer({ corsOrigins: ["http://allowed.example"] });

    expect(await handshakeStatus(address, "http://evil.example")).toBe(REJECTED_HANDSHAKE_STATUS);
  });

  it("rejects a handshake with no Origin when an allowlist is configured", async () => {
    const address = await startServer({ corsOrigins: ["http://allowed.example"] });

    expect(await handshakeStatus(address)).toBe(REJECTED_HANDSHAKE_STATUS);
  });

  it("accepts a handshake from an allowed Origin", async () => {
    const address = await startServer({ corsOrigins: ["http://allowed.example"] });

    expect(await handshakeStatus(address, "http://allowed.example")).toBe(101);
  });

  it("keeps allowing all origins when the allowlist is empty", async () => {
    const address = await startServer({ corsOrigins: [] });

    expect(await handshakeStatus(address, "http://anything.example")).toBe(101);
  });

  it("rejects a disallowed socket.io client at connect time", async () => {
    const address = await startServer({ corsOrigins: ["http://allowed.example"] });
    const socket = io(address, {
      transports: ["websocket"],
      reconnection: false,
      extraHeaders: { Origin: "http://evil.example" }
    });
    activeClients.push(socket);

    await connectError(socket);
    expect(socket.connected).toBe(false);
  });
});

describe("trust proxy client identity", () => {
  it("keys connections by forwarded IP so each proxy client gets its own bucket", async () => {
    const records: LogRecord[] = [];
    const logger: FakeLogger = {
      log(level, message, fields) {
        records.push({ level, message, fields });
      }
    };
    const address = await startServer({ trustProxy: true, logger });

    await connect(address, { "X-Forwarded-For": "203.0.113.10, 10.0.0.1" });
    await connect(address, { "X-Forwarded-For": "198.51.100.20, 10.0.0.1" });

    const acceptedIps = records
      .filter((record) => record.message === "connection accepted")
      .map((record) => record.fields.ip);
    expect(acceptedIps).toEqual(["203.0.113.10", "198.51.100.20"]);
  });

  it("shares one bucket under the proxy address when trustProxy is off", async () => {
    const records: LogRecord[] = [];
    const logger: FakeLogger = {
      log(level, message, fields) {
        records.push({ level, message, fields });
      }
    };
    const address = await startServer({ trustProxy: false, logger });

    await connect(address, { "X-Forwarded-For": "203.0.113.10" });
    await connect(address, { "X-Forwarded-For": "198.51.100.20" });

    const acceptedIps = records
      .filter((record) => record.message === "connection accepted")
      .map((record) => record.fields.ip);
    expect(acceptedIps).toHaveLength(2);
    expect(acceptedIps[0]).toBe(acceptedIps[1]);
  });
});

describe("control-message rate limit", () => {
  it("rate-limits a resync flood with a retryable RATE_LIMITED error", async () => {
    const address = await startServer({});
    const socket = await connect(address);
    const { state } = await createRoom(socket);
    const errorPromise = nextEvent(socket, "protocol:error", 5_000);

    for (let attempt = 0; attempt < 40; attempt += 1) {
      socket.emit("sync:resync-request", {
        protocolVersion: PROTOCOL_VERSION,
        roomId: state.roomId,
        reason: "manual"
      });
    }

    const error = await errorPromise;
    expect(error).toMatchObject({ code: "RATE_LIMITED", retryable: true });
  }, 10_000);

  it("allows a normal five-second ping cadence indefinitely", async () => {
    const clock = new RoomClock();
    const address = await startServer({ clock });
    const socket = await connect(address);

    for (let sample = 0; sample < 12; sample += 1) {
      const pong = nextEvent(socket, "sync:pong");
      socket.emit("sync:ping", { protocolVersion: PROTOCOL_VERSION, clientTime: sample });
      expect(await pong).toMatchObject({ clientTime: sample });
      clock.advance(5_000);
    }
  }, 10_000);
});

describe("structured correlation logging", () => {
  it("never logs reconnect tokens and attaches room and player identifiers", async () => {
    const records: LogRecord[] = [];
    const logger: FakeLogger = {
      log(level, message, fields) {
        records.push({ level, message, fields });
      }
    };
    const address = await startServer({ logger });
    const host = await connect(address);
    const { state, credentials } = await createRoom(host);

    host.disconnect();
    const reconnect = await connect(address);
    const reconnected = nextEvent(reconnect, "room:reconnected");
    reconnect.emit("room:join", {
      protocolVersion: PROTOCOL_VERSION,
      roomCode: state.roomCode,
      displayName: "Host",
      preferredElement: "fire",
      reconnectToken: credentials.reconnectToken
    });
    await reconnected;
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(records.length).toBeGreaterThan(0);
    for (const record of records) {
      expect(Object.keys(record.fields)).not.toContain("reconnectToken");
      expect(JSON.stringify(record.fields)).not.toContain(credentials.reconnectToken);
    }

    const roomLogs = records.filter((record) =>
      ["room created", "room reconnected"].includes(record.message)
    );
    expect(roomLogs.length).toBeGreaterThanOrEqual(2);
    for (const record of roomLogs) {
      expect(record.fields).toMatchObject({
        roomId: state.roomId,
        playerId: state.hostPlayerId
      });
    }
  }, 10_000);
});
