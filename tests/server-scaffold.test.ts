import type { Socket } from "socket.io-client";
import { io } from "socket.io-client";
import { afterEach, describe, expect, it } from "vitest";
import { createGameServer, type GameServer } from "@forest-ice-fire/server";
import { PROTOCOL_VERSION } from "@forest-ice-fire/shared";

let activeServer: GameServer | undefined;
let activeClient: Socket | undefined;

afterEach(async () => {
  activeClient?.disconnect();
  activeServer?.cleanup();
  await activeServer?.io.close();
  await activeServer?.app.close();
  activeClient = undefined;
  activeServer = undefined;
});

describe("server scaffold", () => {
  it("serves health and readiness", async () => {
    activeServer = createGameServer({
      host: "127.0.0.1",
      port: 0,
      corsOrigins: [],
      logLevel: "silent"
    });
    const address = await activeServer.app.listen({ host: "127.0.0.1", port: 0 });

    const health = await fetch(`${address}/healthz`);
    const readiness = await fetch(`${address}/readyz`);

    expect(health.status).toBe(200);
    expect(await health.json()).toEqual({ status: "ok" });
    expect(readiness.status).toBe(200);
    expect(await readiness.json()).toEqual({ status: "ready", protocolVersion: PROTOCOL_VERSION });
  });

  it("sends a protocol hello over WebSocket", async () => {
    activeServer = createGameServer({
      host: "127.0.0.1",
      port: 0,
      corsOrigins: [],
      logLevel: "silent"
    });
    const address = await activeServer.app.listen({ host: "127.0.0.1", port: 0 });
    activeClient = io(address, { transports: ["websocket"], reconnection: false });

    const hello = await new Promise<import("@forest-ice-fire/shared").ProtocolHello>((resolve) => {
      activeClient?.once("protocol:hello", resolve);
    });

    expect(hello.protocolVersion).toBe(PROTOCOL_VERSION);
    expect(hello.socketId).toBe(activeClient.id);
    expect(hello.transports).toEqual(["websocket"]);
  });
});
