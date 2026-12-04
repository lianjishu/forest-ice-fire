import { io, type Socket } from "socket.io-client";
import { afterEach, describe, expect, it } from "vitest";
import { createGameServer, type GameServer } from "@forest-ice-fire/server";
import { LEVELS, PROTOCOL_VERSION, type Level } from "@forest-ice-fire/shared";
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
let restoreTestLevels: (() => void) | undefined;
const activeClients: ClientSocket[] = [];

afterEach(async () => {
  restoreTestLevels?.();
  restoreTestLevels = undefined;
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
  socket.emit("room:create", { protocolVersion: PROTOCOL_VERSION, displayName, preferredElement });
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
    protocolVersion: PROTOCOL_VERSION,
    roomCode,
    displayName,
    preferredElement,
    ...(reconnectToken ? { reconnectToken } : {})
  });
  const state = await statePromise;
  return { socket, state };
}

function useRestartTestLevels(): void {
  const mutableLevels = LEVELS as unknown as Level[];
  const originals = mutableLevels.map((level) => ({ ...level }));
  for (const level of mutableLevels) {
    Object.assign(level, {
      worldWidth: 400,
      worldHeight: 700,
      spawns: { fire: { x: 40, y: 610 }, ice: { x: 80, y: 610 } },
      platforms: [
        {
          id: `${level.id}-ground`,
          x: 0,
          y: 640,
          width: 400,
          height: 32,
          oneWay: false,
          material: "ground"
        }
      ],
      hazards: [],
      gems: [
        { id: `${level.id}-fire-gem`, element: "fire", x: 150, y: 600 },
        { id: `${level.id}-ice-gem`, element: "ice", x: 150, y: 600 }
      ],
      checkpoints: [],
      exits: [
        { id: `${level.id}-fire-exit`, element: "fire", x: 240, y: 580, width: 48, height: 60 },
        { id: `${level.id}-ice-exit`, element: "ice", x: 240, y: 580, width: 48, height: 60 }
      ],
      decorations: [],
      teachingHints: []
    });
  }
  restoreTestLevels = () => {
    mutableLevels.forEach((level, index) => Object.assign(level, originals[index]));
  };
}

async function completeRun(
  host: Awaited<ReturnType<typeof createRoom>>,
  guestSocket: ClientSocket
): Promise<void> {
  const sequences = new Map<string, number>();
  const states = new Map<string, GameSnapshot | GameFullState>();
  let activeAttemptId: string | null = null;
  const completed = new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(
        new Error(`Run did not complete; last states: ${JSON.stringify([...states.values()])}`)
      );
    }, 30_000);
    function onSnapshot(state: GameSnapshot | GameFullState): void {
      if (state.phase === "completed") {
        cleanup();
        resolve();
        return;
      }
      states.set(state.roomId, state);
      if (activeAttemptId !== state.levelAttemptId) {
        activeAttemptId = state.levelAttemptId;
        sequences.clear();
      }
      if (state.phase !== "playing") return;
      for (const player of state.players) {
        const socket = player.playerId === host.state.hostPlayerId ? host.socket : guestSocket;
        const inputSeq = (sequences.get(player.playerId) ?? 0) + 1;
        sequences.set(player.playerId, inputSeq);
        socket.emit("player:input", {
          protocolVersion: PROTOCOL_VERSION,
          roomId: state.roomId,
          playerId: player.playerId,
          connectionEpoch: player.connectionEpoch,
          inputSeq,
          axis: player.x >= 260 ? 0 : 1,
          jumpHeld: false,
          jumpPressId: 0
        });
      }
    }
    const onFullState = (state: GameFullState) => onSnapshot(state);
    host.socket.on("game:full-state", onFullState);
    host.socket.on("game:snapshot", onSnapshot);
    host.socket.on("match:completed", () => {
      cleanup();
      resolve();
    });
    function cleanup(): void {
      clearTimeout(timer);
      host.socket.off("game:full-state", onFullState);
      host.socket.off("game:snapshot", onSnapshot);
      host.socket.off("match:completed");
    }
  });
  await completed;
}

describe("two-client multiplayer", () => {
  it("coordinates restart confirmations and starts a new run after completion", async () => {
    useRestartTestLevels();
    const address = await startServer();
    const host = await createRoom(address, "Host", "fire");
    const guest = await joinRoom(address, host.state.roomCode, "Guest", "ice");
    const hostPlayer = guest.state.players.find(
      (player) => player.playerId === host.state.hostPlayerId
    )!;
    const startedPromise = nextEvent(host.socket, "match:started");
    for (const client of [host, guest]) {
      client.socket.emit("room:ready", {
        protocolVersion: PROTOCOL_VERSION,
        roomId: host.state.roomId,
        ready: true
      });
    }
    const started = await startedPromise;
    await waitForEvent<GameSnapshot>(
      host.socket,
      "game:snapshot",
      (state) => state.phase === "playing"
    );

    const firstConfirmation = Promise.all(
      [host.socket, guest.socket].map((socket) =>
        waitForEvent(socket, "room:state", (state) =>
          state.restartConfirmedPlayerIds.includes(hostPlayer.playerId)
        )
      )
    );
    host.socket.emit("match:restart-request", {
      protocolVersion: PROTOCOL_VERSION,
      roomId: host.state.roomId,
      confirm: true
    });
    const confirmed = await firstConfirmation;
    for (const state of confirmed) {
      expect(state.restartConfirmedPlayerIds).toEqual([hostPlayer.playerId]);
    }
    expect(confirmed[0]?.phase).toBe("playing");

    const cancellations = Promise.all([
      nextEvent(host.socket, "room:state"),
      nextEvent(guest.socket, "room:state")
    ]);
    host.socket.emit("match:restart-request", {
      protocolVersion: PROTOCOL_VERSION,
      roomId: host.state.roomId,
      confirm: false
    });
    for (const state of await cancellations) {
      expect(state.restartConfirmedPlayerIds).toEqual([]);
    }

    const guestConfirmation = Promise.all([
      nextEvent(host.socket, "room:state"),
      nextEvent(guest.socket, "room:state")
    ]);
    guest.socket.emit("match:restart-request", {
      protocolVersion: PROTOCOL_VERSION,
      roomId: host.state.roomId,
      confirm: true
    });
    for (const state of await guestConfirmation) {
      expect(state.restartConfirmedPlayerIds).toEqual([
        guest.state.players.find((player) => player.playerId !== hostPlayer.playerId)!.playerId
      ]);
    }

    const restarted = nextEvent(host.socket, "match:started");
    const restartedState = waitForEvent<GameFullState>(
      host.socket,
      "game:full-state",
      (state) => state.levelAttemptId !== started.levelAttemptId && state.phase === "countdown"
    );
    host.socket.emit("match:restart-request", {
      protocolVersion: PROTOCOL_VERSION,
      roomId: host.state.roomId,
      confirm: true
    });
    expect((await restarted).runId).toBe(started.runId);
    const fullState = await restartedState;
    expect(fullState.players.map((player) => player.ackInputSeq)).toEqual([0, 0]);

    const completedPromise = nextEvent(host.socket, "match:completed", 30_000);
    void completedPromise.catch(() => undefined);
    const guestPlayerId = guest.state.players.find(
      (player) => player.playerId !== hostPlayer.playerId
    )!.playerId;
    const finalConfirmations = Promise.all(
      [host.socket, guest.socket].map((socket) =>
        waitForEvent(
          socket,
          "room:state",
          (state) =>
            state.phase === "completed" && state.restartConfirmedPlayerIds.includes(guestPlayerId),
          30_000
        )
      )
    );
    void finalConfirmations.catch(() => undefined);
    await completeRun(host, guest.socket);
    const completed = await completedPromise;
    const oldRunId = completed.runId;

    guest.socket.emit("match:restart-request", {
      protocolVersion: PROTOCOL_VERSION,
      roomId: host.state.roomId,
      confirm: true
    });
    for (const state of await finalConfirmations) {
      expect(state).toMatchObject({
        phase: "completed",
        restartConfirmedPlayerIds: [
          guest.state.players.find((player) => player.playerId !== hostPlayer.playerId)!.playerId
        ]
      });
    }

    const newRunPromise = nextEvent(host.socket, "match:started");
    host.socket.emit("match:restart-request", {
      protocolVersion: PROTOCOL_VERSION,
      roomId: host.state.roomId,
      confirm: true
    });
    const newRun = await newRunPromise;
    expect(newRun.runId).not.toBe(oldRunId);
    expect(newRun.levelId).toBe("forest-01");
    expect(newRun.levelAttemptId).not.toBe(fullState.levelAttemptId);
  }, 40_000);

  it("runs create, join, ready, countdown, movement, pause, and reconnect", async () => {
    const address = await startServer();
    const host = await createRoom(address, "Host", "fire");
    const guest = await joinRoom(address, host.state.roomCode, "Guest", "ice");
    expect(guest.state.players).toHaveLength(2);
    expect(guest.state.players.map((player) => player.element).sort()).toEqual(["fire", "ice"]);

    const third = await connect(address);
    const fullErrorPromise = nextEvent(third, "protocol:error");
    third.emit("room:join", {
      protocolVersion: PROTOCOL_VERSION,
      roomCode: host.state.roomCode,
      displayName: "Third",
      preferredElement: "fire"
    });
    expect(await fullErrorPromise).toMatchObject({ code: "ROOM_FULL" });
    third.disconnect();

    const elementErrorPromise = nextEvent(guest.socket, "protocol:error");
    guest.socket.emit("room:select-element", {
      protocolVersion: PROTOCOL_VERSION,
      roomId: host.state.roomId,
      element: "fire"
    });
    expect(await elementErrorPromise).toMatchObject({ code: "ELEMENT_TAKEN" });

    const startedPromise = nextEvent(host.socket, "match:started");
    host.socket.emit("room:ready", {
      protocolVersion: PROTOCOL_VERSION,
      roomId: host.state.roomId,
      ready: true
    });
    guest.socket.emit("room:ready", {
      protocolVersion: PROTOCOL_VERSION,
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
      protocolVersion: PROTOCOL_VERSION,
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
    host.socket.emit("pause:request", {
      protocolVersion: PROTOCOL_VERSION,
      roomId: host.state.roomId
    });
    const paused = await pausedPromise;
    const frozenStatePromise = nextEvent(host.socket, "game:full-state");
    host.socket.emit("sync:resync-request", {
      protocolVersion: PROTOCOL_VERSION,
      roomId: host.state.roomId,
      reason: "manual"
    });
    const frozenState = (await frozenStatePromise) as GameFullState;
    expect(frozenState.phase).toBe("paused");
    expect(frozenState.serverTick).toBe(paused.serverTick);

    const resumedPromise = nextEvent(guest.socket, "match:resumed");
    guest.socket.emit("pause:request", {
      protocolVersion: PROTOCOL_VERSION,
      roomId: host.state.roomId
    });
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
      protocolVersion: PROTOCOL_VERSION,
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
