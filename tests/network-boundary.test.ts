import { io, type Socket } from "socket.io-client";
import { afterEach, describe, expect, it } from "vitest";
import { createGameServer, type GameServer } from "@forest-ice-fire/server";
import {
  INPUT_BUCKET_CAPACITY,
  PROTOCOL_VERSION,
  RECONNECT_GRACE_MS,
  type ClientToServerEvents,
  type GameSnapshot,
  type ServerEventName,
  type ServerEventPayloads,
  type ServerToClientEvents
} from "@forest-ice-fire/shared";

type ClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

class RoomClock {
  time = 1_000;

  now(): number {
    return this.time;
  }

  advance(ms: number): void {
    this.time += ms;
  }
}

let server: GameServer | undefined;
let clock: RoomClock | undefined;
const clients: ClientSocket[] = [];

afterEach(async () => {
  server?.cleanup();
  for (const client of clients.splice(0)) client.disconnect();
  await server?.io.close();
  await server?.app.close();
  server = undefined;
  clock = undefined;
});

async function startServer(): Promise<string> {
  clock = new RoomClock();
  server = createGameServer(
    {
      host: "127.0.0.1",
      port: 0,
      corsOrigins: [],
      logLevel: "silent"
    },
    { clock }
  );
  return server.app.listen({ host: "127.0.0.1", port: 0 });
}

function nextEvent<K extends ServerEventName>(
  socket: ClientSocket,
  event: K
): Promise<ServerEventPayloads[K]> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, listener);
      reject(new Error(`Timed out waiting for ${event}`));
    }, 5_000);
    const listener = (payload: ServerEventPayloads[K]) => {
      clearTimeout(timer);
      socket.off(event, listener);
      resolve(payload);
    };
    socket.on(event, listener);
  });
}

function waitForSnapshot(
  socket: ClientSocket,
  predicate: (snapshot: GameSnapshot) => boolean
): Promise<GameSnapshot> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off("game:snapshot", listener);
      reject(new Error("Timed out waiting for matching snapshot"));
    }, 5_000);
    const listener = (snapshot: GameSnapshot) => {
      if (!predicate(snapshot)) return;
      clearTimeout(timer);
      socket.off("game:snapshot", listener);
      resolve(snapshot);
    };
    socket.on("game:snapshot", listener);
  });
}

async function connect(address: string): Promise<ClientSocket> {
  const socket = io(address, { transports: ["websocket"], reconnection: false });
  clients.push(socket);
  await nextEvent(socket, "protocol:hello");
  return socket;
}

async function createRoom(address: string, name = "Host") {
  const socket = await connect(address);
  const statePromise = nextEvent(socket, "room:state");
  const credentialsPromise = nextEvent(socket, "room:credentials");
  socket.emit("room:create", {
    protocolVersion: PROTOCOL_VERSION,
    displayName: name,
    preferredElement: "fire"
  });
  const [state, credentials] = await Promise.all([statePromise, credentialsPromise]);
  return { socket, state, credentials };
}

async function joinRoom(address: string, roomCode: string, reconnectToken?: string) {
  const socket = await connect(address);
  const statePromise = nextEvent(socket, "room:state");
  const credentialsPromise = reconnectToken ? undefined : nextEvent(socket, "room:credentials");
  socket.emit("room:join", {
    protocolVersion: PROTOCOL_VERSION,
    roomCode,
    displayName: "Guest",
    preferredElement: "ice",
    ...(reconnectToken ? { reconnectToken } : {})
  });
  const [state, credentials] = await Promise.all([statePromise, credentialsPromise]);
  return { socket, state, credentials };
}

async function startMatch(host: Awaited<ReturnType<typeof createRoom>>, address: string) {
  const roomId = host.state.roomId;
  const guest = await joinRoom(address, host.state.roomCode);
  const started = nextEvent(host.socket, "match:started");
  host.socket.emit("room:ready", { protocolVersion: PROTOCOL_VERSION, roomId, ready: true });
  guest.socket.emit("room:ready", { protocolVersion: PROTOCOL_VERSION, roomId, ready: true });
  await started;
  await waitForSnapshot(host.socket, (snapshot) => snapshot.phase === "playing");
}

function inputFor(
  roomId: string,
  playerId: string,
  inputSeq: number,
  axis: number,
  connectionEpoch = 0
) {
  return {
    protocolVersion: PROTOCOL_VERSION as const,
    roomId,
    playerId,
    connectionEpoch,
    inputSeq,
    axis,
    jumpHeld: false,
    jumpPressId: 0
  };
}

describe("Socket.IO network boundaries", () => {
  it("issues both credentials and rejects forged, unknown, malformed, and oversized input", async () => {
    const address = await startServer();
    const host = await createRoom(address);
    const guest = await joinRoom(address, host.state.roomCode);
    expect(guest.credentials).toMatchObject({
      playerId: guest.state.players[1]?.playerId,
      connectionEpoch: 0
    });
    expect(guest.credentials?.reconnectToken).toEqual(expect.any(String));

    const hostPlayer = host.state.players[0]!;
    const forged = nextEvent(host.socket, "protocol:error");
    (host.socket as unknown as { emit(event: string, payload: unknown): void }).emit(
      "player:input",
      {
        ...inputFor(host.state.roomId, hostPlayer.playerId, 1, 1),
        position: { x: 99999, y: 0 },
        deaths: 100,
        completed: true
      }
    );
    expect(await forged).toMatchObject({ code: "INVALID_PAYLOAD" });

    const unknown = nextEvent(host.socket, "protocol:error");
    (host.socket as unknown as { emit(event: string, payload: unknown): void }).emit(
      "player:teleport",
      {}
    );
    expect(await unknown).toMatchObject({ code: "UNKNOWN_EVENT" });

    const malformed = nextEvent(host.socket, "protocol:error");
    host.socket.emit("player:input", { protocolVersion: PROTOCOL_VERSION } as never);
    expect(await malformed).toMatchObject({ code: "INVALID_PAYLOAD" });

    const oversized = nextEvent(host.socket, "protocol:error");
    host.socket.emit("player:input", {
      ...inputFor(host.state.roomId, hostPlayer.playerId, 1, 1),
      padding: "x".repeat(2_100)
    } as never);
    expect(await oversized).toMatchObject({ code: "PAYLOAD_TOO_LARGE" });
    expect(host.socket.connected).toBe(true);
  });

  it("buffers reordered input, suppresses duplicates, and rejects stale epochs", async () => {
    const address = await startServer();
    const host = await createRoom(address);
    const roomId = host.state.roomId;
    const playerId = host.state.players[0]!.playerId;
    await startMatch(host, address);

    host.socket.emit("player:input", inputFor(roomId, playerId, 2, 1));
    host.socket.emit("player:input", inputFor(roomId, playerId, 1, -1));
    const replayed = await waitForSnapshot(host.socket, (snapshot) =>
      snapshot.players.some((player) => player.playerId === playerId && player.ackInputSeq === 2)
    );
    expect(replayed.players.find((player) => player.playerId === playerId)).toMatchObject({
      ackInputSeq: 2,
      facing: 1
    });

    host.socket.emit("player:input", inputFor(roomId, playerId, 3, -1));
    host.socket.emit("player:input", inputFor(roomId, playerId, 3, 1));
    const duplicate = await waitForSnapshot(host.socket, (snapshot) =>
      snapshot.players.some((player) => player.playerId === playerId && player.ackInputSeq === 3)
    );
    expect(duplicate.players.find((player) => player.playerId === playerId)).toMatchObject({
      ackInputSeq: 3,
      facing: -1
    });

    const staleEpoch = nextEvent(host.socket, "protocol:error");
    host.socket.emit("player:input", inputFor(roomId, playerId, 4, 1, 1));
    expect(await staleEpoch).toMatchObject({ code: "STALE_EPOCH" });
  }, 15_000);

  it("requires resynchronization after an excessive input gap", async () => {
    const address = await startServer();
    const host = await createRoom(address);
    const roomId = host.state.roomId;
    const playerId = host.state.players[0]!.playerId;
    await startMatch(host, address);
    host.socket.emit("player:input", inputFor(roomId, playerId, 1, 0));
    host.socket.emit("player:input", inputFor(roomId, playerId, 3, 0));
    const ordered = nextEvent(host.socket, "sync:pong");
    host.socket.emit("sync:ping", { protocolVersion: PROTOCOL_VERSION, clientTime: 2 });
    await ordered;
    clock!.advance(275);
    const gap = nextEvent(host.socket, "protocol:error");
    host.socket.emit("player:input", inputFor(roomId, playerId, 4, 0));
    expect(await gap).toMatchObject({ code: "INPUT_SEQUENCE_GAP" });
  }, 15_000);

  it("rejects invalid reconnect credentials without establishing membership", async () => {
    const address = await startServer();
    const host = await createRoom(address);
    host.socket.disconnect();
    const reconnect = await connect(address);
    const error = nextEvent(reconnect, "protocol:error");
    reconnect.emit("room:join", {
      protocolVersion: PROTOCOL_VERSION,
      roomCode: host.state.roomCode,
      displayName: "Host",
      preferredElement: "fire",
      reconnectToken: "0".repeat(64)
    });
    expect(await error).toMatchObject({ code: "NOT_ROOM_MEMBER" });

    const notMember = nextEvent(reconnect, "protocol:error");
    reconnect.emit("pause:request", {
      protocolVersion: PROTOCOL_VERSION,
      roomId: host.state.roomId
    });
    expect(await notMember).toMatchObject({ code: "NOT_ROOM_MEMBER" });
  });

  it("releases the owner quota after explicit leave and reconnect timeout", async () => {
    const address = await startServer();
    const first = await createRoom(address, "First");
    const second = await createRoom(address, "Second");
    clock!.advance(60_000);
    const third = await connect(address);
    const roomLimit = nextEvent(third, "protocol:error");
    third.emit("room:create", {
      protocolVersion: PROTOCOL_VERSION,
      displayName: "Over limit",
      preferredElement: "fire"
    });
    expect(await roomLimit).toMatchObject({ code: "RATE_LIMITED" });

    for (const room of [first, second]) {
      const left = nextEvent(room.socket, "sync:pong");
      room.socket.emit("room:leave", {
        protocolVersion: PROTOCOL_VERSION,
        roomId: room.state.roomId
      });
      room.socket.emit("sync:ping", { protocolVersion: PROTOCOL_VERSION, clientTime: 1 });
      expect(await left).toMatchObject({ clientTime: 1 });
    }
    clock!.advance(60_000);
    const replacement = await createRoom(address, "Replacement");
    expect(replacement.state.players).toHaveLength(1);

    replacement.socket.disconnect();
    clock!.advance(RECONNECT_GRACE_MS);
    await new Promise((resolve) => setTimeout(resolve, 80));
    clock!.advance(60_000);
    const afterTimeout = await createRoom(address, "After timeout");
    expect(afterTimeout.state.roomId).not.toBe(replacement.state.roomId);
  }, 10_000);

  it("rejects unknown or malformed character selections at the schema boundary", async () => {
    const address = await startServer();
    const host = await createRoom(address);
    const guest = await joinRoom(address, host.state.roomCode);

    const invalidSelects: unknown[] = [
      { protocolVersion: PROTOCOL_VERSION, roomId: host.state.roomId, character: "fire-ninja" },
      { protocolVersion: PROTOCOL_VERSION, roomId: host.state.roomId, character: "FIRE-KENNEY" },
      { protocolVersion: PROTOCOL_VERSION, roomId: host.state.roomId, character: 42 },
      { protocolVersion: PROTOCOL_VERSION, roomId: host.state.roomId },
      { protocolVersion: PROTOCOL_VERSION, roomId: host.state.roomId, element: "fire" }
    ];
    for (const payload of invalidSelects) {
      const attacker = await connect(address);
      const error = nextEvent(attacker, "protocol:error");
      (attacker as unknown as { emit(event: string, data: unknown): void }).emit(
        "room:select-character",
        payload
      );
      expect(await error).toMatchObject({ code: "INVALID_PAYLOAD" });
      attacker.disconnect();
    }

    const invalidCreate = await connect(address);
    const createError = nextEvent(invalidCreate, "protocol:error");
    (invalidCreate as unknown as { emit(event: string, data: unknown): void }).emit("room:create", {
      protocolVersion: PROTOCOL_VERSION,
      displayName: "Bad",
      preferredElement: "fire",
      preferredCharacter: "fire-ninja"
    });
    expect(await createError).toMatchObject({ code: "INVALID_PAYLOAD" });

    // 合法角色仍然可以正常切换，并在 room:state 中同步。
    const changed = new Promise<ServerEventPayloads["room:state"]>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Timed out waiting for room:state")), 5_000);
      host.socket.on("room:state", (state) => {
        if (
          state.players.some(
            (player) =>
              player.playerId !== host.state.hostPlayerId && player.character === "ice-adventurer"
          )
        ) {
          clearTimeout(timer);
          resolve(state);
        }
      });
    });
    guest.socket.emit("room:select-character", {
      protocolVersion: PROTOCOL_VERSION,
      roomId: host.state.roomId,
      character: "ice-adventurer"
    });
    const finalState = await changed;
    expect(
      finalState.players.find((player) => player.character === "ice-adventurer")
    ).toMatchObject({ element: "ice", character: "ice-adventurer" });
  });

  it("enforces input and schema error limits", async () => {
    const address = await startServer();
    const host = await createRoom(address);
    const roomId = host.state.roomId;
    const playerId = host.state.players[0]!.playerId;
    await startMatch(host, address);
    const limited = nextEvent(host.socket, "protocol:error");
    for (let sequence = 1; sequence <= INPUT_BUCKET_CAPACITY + 1; sequence += 1) {
      host.socket.emit("player:input", inputFor(roomId, playerId, sequence, 0));
    }
    expect(await limited).toMatchObject({ code: "RATE_LIMITED" });

    const malformed = await connect(address);
    const finalError = nextEvent(malformed, "protocol:error");
    for (let attempt = 0; attempt < 5; attempt += 1) {
      malformed.emit("room:create", { protocolVersion: PROTOCOL_VERSION } as never);
    }
    expect(await finalError).toMatchObject({ code: "INVALID_PAYLOAD" });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(malformed.connected).toBe(false);
  }, 10_000);
});
