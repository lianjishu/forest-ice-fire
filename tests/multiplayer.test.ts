import { io, type Socket } from "socket.io-client";
import { afterEach, describe, expect, it } from "vitest";
import { createGameServer, type GameServer } from "@forest-ice-fire/server";
import type {
  ClientToServerEvents,
  GameFullState,
  GameSnapshot,
  ServerEventName,
  ServerEventPayloads,
  ServerToClientEvents
} from "@forest-ice-fire/shared";

type ClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

let activeServer: GameServer | undefined;
const activeClients: ClientSocket[] = [];

afterEach(async () => {
  activeServer?.cleanup();
  for (const client of activeClients.splice(0)) client.disconnect();
  await activeServer?.io.close();
  await activeServer?.app.close();
  activeServer = undefined;
});

async function startServer(): Promise<string> {
  activeServer = createGameServer({
    host: "127.0.0.1",
    port: 0,
    corsOrigins: [],
    logLevel: "silent"
  });
  return activeServer.app.listen({ host: "127.0.0.1", port: 0 });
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

function waitForEvent<K extends ServerEventName>(
  socket: ClientSocket,
  event: K,
  predicate: (payload: ServerEventPayloads[K]) => boolean,
  timeoutMs = 5_000
): Promise<ServerEventPayloads[K]> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, listener);
      reject(new Error(`Timed out waiting for ${event}`));
    }, timeoutMs);
    const listener = (payload: ServerEventPayloads[K]) => {
      if (!predicate(payload)) return;
      clearTimeout(timer);
      socket.off(event, listener);
      resolve(payload);
    };
    socket.on(event, listener);
  });
}

async function connect(address: string): Promise<ClientSocket> {
  const socket = io(address, { transports: ["websocket"], reconnection: false });
  activeClients.push(socket);
  await nextEvent(socket, "protocol:hello");
  return socket;
}

async function createRoom(address: string, displayName: string, preferredElement: "fire" | "ice") {
  const socket = await connect(address);
  const statePromise = nextEvent(socket, "room:state");
  const credentialsPromise = nextEvent(socket, "room:credentials");
  socket.emit("room:create", { protocolVersion: 1, displayName, preferredElement });
  const [state, credentials] = await Promise.all([statePromise, credentialsPromise]);
  return { socket, state, credentials };
}

async function joinRoom(
  address: string,
  roomCode: string,
  displayName: string,
  preferredElement: "fire" | "ice",
  reconnectToken?: string
) {
  const socket = await connect(address);
  const statePromise = nextEvent(socket, "room:state");
  socket.emit("room:join", {
    protocolVersion: 1,
    roomCode,
    displayName,
    preferredElement,
    ...(reconnectToken ? { reconnectToken } : {})
  });
  const state = await statePromise;
  return { socket, state };
}

describe("two-client multiplayer", () => {
  it("runs create, join, ready, countdown, movement, pause, and reconnect", async () => {
    const address = await startServer();
    const host = await createRoom(address, "Host", "fire");
    const guest = await joinRoom(address, host.state.roomCode, "Guest", "ice");
    expect(guest.state.players).toHaveLength(2);
    expect(guest.state.players.map((player) => player.element).sort()).toEqual(["fire", "ice"]);

    const third = await connect(address);
    const fullErrorPromise = nextEvent(third, "protocol:error");
    third.emit("room:join", {
      protocolVersion: 1,
      roomCode: host.state.roomCode,
      displayName: "Third",
      preferredElement: "fire"
    });
    expect(await fullErrorPromise).toMatchObject({ code: "ROOM_FULL" });
    third.disconnect();

    const elementErrorPromise = nextEvent(guest.socket, "protocol:error");
    guest.socket.emit("room:select-element", {
      protocolVersion: 1,
      roomId: host.state.roomId,
      element: "fire"
    });
    expect(await elementErrorPromise).toMatchObject({ code: "ELEMENT_TAKEN" });

    const startedPromise = nextEvent(host.socket, "match:started");
    host.socket.emit("room:ready", {
      protocolVersion: 1,
      roomId: host.state.roomId,
      ready: true
    });
    guest.socket.emit("room:ready", {
      protocolVersion: 1,
      roomId: host.state.roomId,
      ready: true
    });
    const started = await startedPromise;
    expect(started.countdownTicks).toBe(180);

    const playingPromise = waitForEvent<GameSnapshot>(
      host.socket,
      "game:snapshot",
      (snapshot) => snapshot.phase === "playing"
    );
    const hostPlayer = host.state.players.find(
      (player) => player.playerId === host.state.hostPlayerId
    )!;
    const movementPromise = waitForEvent<GameSnapshot>(
      host.socket,
      "game:snapshot",
      (snapshot) => snapshot.players[0]!.ackInputSeq >= 1 && snapshot.players[0]!.x > 96
    );
    host.socket.emit("player:input", {
      protocolVersion: 1,
      roomId: host.state.roomId,
      playerId: hostPlayer.playerId,
      connectionEpoch: hostPlayer.connectionEpoch,
      inputSeq: 1,
      axis: 1,
      jumpHeld: false,
      jumpPressId: 0
    });
    const playing = await playingPromise;
    const moved = await movementPromise;
    expect(playing.phase).toBe("playing");
    expect(moved.players[0]!.x).toBeGreaterThan(96);

    const pausedPromise = nextEvent(guest.socket, "match:paused");
    host.socket.emit("pause:request", { protocolVersion: 1, roomId: host.state.roomId });
    const paused = await pausedPromise;
    const frozenStatePromise = nextEvent(host.socket, "game:full-state");
    host.socket.emit("sync:resync-request", {
      protocolVersion: 1,
      roomId: host.state.roomId,
      reason: "manual"
    });
    const frozenState = (await frozenStatePromise) as GameFullState;
    expect(frozenState.phase).toBe("paused");
    expect(frozenState.serverTick).toBe(paused.serverTick);

    const resumedPromise = nextEvent(guest.socket, "match:resumed");
    guest.socket.emit("pause:request", { protocolVersion: 1, roomId: host.state.roomId });
    const resumed = await resumedPromise;
    const guestPlayer = guest.state.players.find(
      (player) => player.playerId !== hostPlayer.playerId
    )!;
    expect(resumed.resumedByPlayerId).toBe(guestPlayer.playerId);

    const reconnectPausedPromise = nextEvent(guest.socket, "match:paused");
    host.socket.disconnect();
    await reconnectPausedPromise;

    const reconnectedHost = await connect(address);
    const reconnectGrantedPromise = nextEvent(reconnectedHost, "room:reconnected");
    const reconnectStatePromise = nextEvent(reconnectedHost, "room:state");
    const reconnectFullStatePromise = nextEvent(reconnectedHost, "game:full-state");
    reconnectedHost.emit("room:join", {
      protocolVersion: 1,
      roomCode: host.state.roomCode,
      displayName: "Host",
      preferredElement: "fire",
      reconnectToken: host.credentials.reconnectToken
    });
    expect(reconnectedHost.id).not.toBe(host.socket.id);
    const [reconnectGranted, , reconnectFullState] = await Promise.all([
      reconnectGrantedPromise,
      reconnectStatePromise,
      reconnectFullStatePromise
    ]);
    expect(reconnectGranted).toMatchObject({ connectionEpoch: 1, playerId: hostPlayer.playerId });
    expect(reconnectFullState).toMatchObject({ reason: "reconnect", phase: "paused" });
    expect(
      reconnectFullState.players.find((player) => player.playerId === hostPlayer.playerId)
    ).toMatchObject({
      connectionEpoch: 1,
      ackInputSeq: 0
    });

    const recoveryResumedPromise = nextEvent(guest.socket, "match:resumed");
    expect((await recoveryResumedPromise).resumedByPlayerId).toBe(hostPlayer.playerId);
    const neutralSnapshot = await waitForEvent<GameSnapshot>(
      reconnectedHost,
      "game:snapshot",
      (snapshot) =>
        snapshot.phase === "playing" &&
        snapshot.players.find((player) => player.playerId === hostPlayer.playerId)?.vx === 0
    );
    expect(
      neutralSnapshot.players.find((player) => player.playerId === hostPlayer.playerId)
    ).toMatchObject({
      connectionEpoch: 1,
      ackInputSeq: 0,
      vx: 0
    });
  }, 15_000);
});
