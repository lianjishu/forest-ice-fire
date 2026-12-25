import { describe, expect, it, vi } from "vitest";
import {
  PROTOCOL_VERSION,
  type GameSnapshot,
  type ReconnectGranted,
  type RoomState
} from "@forest-ice-fire/shared";
import { createAppStore } from "./store";
import { ScreenController } from "./screen-controller";

function room(revision = 1): RoomState {
  return {
    protocolVersion: PROTOCOL_VERSION,
    roomId: "room",
    roomCode: "ABC234",
    revision,
    phase: "waiting",
    hostPlayerId: "p1",
    levelId: null,
    players: [
      {
        playerId: "p1",
        displayName: "Host",
        element: "fire",
        character: "fire-kenney",
        ready: false,
        connectionState: "connected",
        connectionEpoch: 1
      }
    ],
    reconnectCountdownMs: null,
    restartConfirmedPlayerIds: []
  };
}

function snapshot(overrides: Partial<GameSnapshot> = {}): GameSnapshot {
  return {
    protocolVersion: PROTOCOL_VERSION,
    roomId: "room",
    runId: "run",
    levelAttemptId: "attempt",
    levelId: "forest-01",
    levelHash: "a".repeat(64),
    serverTick: 120,
    phase: "playing",
    countdownTicks: 0,
    players: [
      {
        playerId: "p1",
        x: 96,
        y: 626,
        vx: 0,
        vy: 0,
        facing: 1,
        grounded: true,
        alive: true,
        deaths: 0,
        invulnerableTicks: 0,
        ackInputSeq: 0,
        connectionEpoch: 1
      },
      {
        playerId: "p2",
        x: 144,
        y: 626,
        vx: 0,
        vy: 0,
        facing: 1,
        grounded: true,
        alive: true,
        deaths: 0,
        invulnerableTicks: 0,
        ackInputSeq: 0,
        connectionEpoch: 1
      }
    ],
    collectedGemIds: [],
    activatedCheckpointIds: [],
    exitHoldTicks: [0, 0],
    lastEventSeq: 0,
    pausedByPlayerId: null,
    ...overrides
  };
}

const credentials: ReconnectGranted = {
  protocolVersion: PROTOCOL_VERSION,
  roomId: "room",
  playerId: "p1",
  connectionEpoch: 2,
  reconnectToken: "a".repeat(20)
};

function setup(session: { roomCode: string; reconnectToken: string } | null = null) {
  const store = createAppStore({ connection: "connected" });
  const saveRoomSession = vi.fn();
  const clearRoomSession = vi.fn();
  const emit = vi.fn();
  const controller = new ScreenController(store, {
    emit,
    saveRoomSession,
    clearRoomSession,
    readRoomSession: () => session
  });
  return { store, controller, emit, saveRoomSession, clearRoomSession };
}

describe("screen controller", () => {
  it("handles initial credentials, full-state, then room state", () => {
    const { store, controller, saveRoomSession } = setup();
    controller.createRoom("Host", "fire");
    controller.applyServerEvent("room:credentials", credentials);
    expect(store.getState().localPlayerId).toBe("p1");
    controller.applyServerEvent("room:state", room());
    expect(saveRoomSession).toHaveBeenCalledWith({
      roomCode: "ABC234",
      reconnectToken: credentials.reconnectToken
    });
    expect(store.getState().screen).toBe("room");
  });

  it("resets the element retry for a fresh join after leaving", () => {
    const { controller, emit } = setup();
    const elementTaken = {
      protocolVersion: PROTOCOL_VERSION,
      code: "ELEMENT_TAKEN",
      message: "Element taken",
      retryable: true
    } as const;
    controller.joinRoom("ABC234", "Guest", "fire");
    controller.applyServerEvent("protocol:error", elementTaken);
    controller.applyServerEvent("room:state", room());
    controller.leaveRoom();
    controller.joinRoom("ABC234", "Guest", "fire");
    controller.applyServerEvent("protocol:error", elementTaken);
    expect(emit).toHaveBeenLastCalledWith("room:join", {
      protocolVersion: PROTOCOL_VERSION,
      roomCode: "ABC234",
      displayName: "Guest",
      preferredElement: "ice"
    });
  });

  it("reconnects with a saved token and requires reconnected plus full-state", () => {
    const { store, controller, emit } = setup({
      roomCode: "ABC234",
      reconnectToken: "a".repeat(20)
    });
    controller.onConnected();
    expect(emit).toHaveBeenCalledWith(
      "room:join",
      expect.objectContaining({ reconnectToken: "a".repeat(20) })
    );
    controller.applyServerEvent("room:state", room());
    expect(store.getState().screen).toBe("room");
    controller.applyServerEvent("room:reconnected", credentials);
    expect(store.getState().connection).toBe("connected");
  });

  it("restores saved identity preferences with the reconnect token", () => {
    const store = createAppStore({ connection: "connected" });
    const emit = vi.fn();
    const controller = new ScreenController(
      store,
      {
        emit,
        saveRoomSession: vi.fn(),
        clearRoomSession: vi.fn(),
        readRoomSession: () => ({
          roomCode: "ABC234",
          reconnectToken: "a".repeat(20)
        })
      },
      { displayName: "<b>Host</b>", element: "fire" }
    );
    controller.onConnected();
    expect(emit).toHaveBeenCalledWith("room:join", {
      protocolVersion: PROTOCOL_VERSION,
      roomCode: "ABC234",
      displayName: "<b>Host</b>",
      preferredElement: "fire",
      reconnectToken: "a".repeat(20)
    });
  });

  it("shows the level transition and restores countdown on the next level", () => {
    const { store, controller } = setup();
    store.setState({
      screen: "game",
      room: { ...room(), phase: "playing" },
      snapshot: snapshot()
    });
    controller.applyServerEvent("match:level-cleared", {
      protocolVersion: PROTOCOL_VERSION,
      roomId: "room",
      runId: "run",
      levelAttemptId: "attempt",
      levelId: "forest-01",
      elapsedTicks: 120,
      nextLevelId: "ice-cave-01"
    });
    expect(store.getState()).toMatchObject({
      screen: "level-cleared",
      room: { phase: "level-cleared" },
      snapshot: { phase: "level-cleared" },
      countdownTicks: null,
      nextLevelId: "ice-cave-01"
    });

    controller.applyServerEvent("match:started", {
      protocolVersion: PROTOCOL_VERSION,
      roomId: "room",
      runId: "run",
      levelAttemptId: "next-attempt",
      levelId: "ice-cave-01",
      levelHash: "b".repeat(64),
      countdownTicks: 180
    });
    expect(store.getState()).toMatchObject({
      screen: "countdown",
      countdownTicks: 180,
      nextLevelId: null
    });
  });

  it("tracks the authoritative countdown from snapshots and clears it once playing", () => {
    const { store, controller } = setup();
    controller.applyServerEvent("match:started", {
      protocolVersion: PROTOCOL_VERSION,
      roomId: "room",
      runId: "run",
      levelAttemptId: "attempt",
      levelId: "forest-01",
      levelHash: "a".repeat(64),
      countdownTicks: 180
    });
    expect(store.getState()).toMatchObject({ screen: "countdown", countdownTicks: 180 });

    controller.applyServerEvent(
      "game:snapshot",
      snapshot({ phase: "countdown", countdownTicks: 120 })
    );
    expect(store.getState()).toMatchObject({ screen: "countdown", countdownTicks: 120 });

    controller.applyServerEvent("game:snapshot", snapshot({ phase: "playing", countdownTicks: 0 }));
    expect(store.getState()).toMatchObject({ screen: "game", countdownTicks: null });
  });

  it("maps a level-cleared full state to the transition screen", () => {
    const { store, controller } = setup();
    store.setState({ nextLevelId: "ice-cave-01" });
    controller.applyServerEvent("game:full-state", {
      ...snapshot({ phase: "level-cleared" }),
      reason: "reconnect"
    });
    expect(store.getState()).toMatchObject({
      screen: "level-cleared",
      snapshot: { phase: "level-cleared" },
      nextLevelId: "ice-cave-01"
    });
  });

  it("sends restart confirmations without optimistic room changes", () => {
    const { store, controller, emit } = setup();
    store.setState({
      screen: "result",
      room: { ...room(), phase: "completed" },
      result: {
        protocolVersion: PROTOCOL_VERSION,
        roomId: "room",
        runId: "run",
        elapsedTicks: 100,
        totalDeaths: [1, 0],
        collectedGems: [3, 2]
      }
    });

    controller.confirmRestart();
    expect(emit).toHaveBeenCalledWith("match:restart-request", {
      protocolVersion: PROTOCOL_VERSION,
      roomId: "room",
      confirm: true
    });
    expect(store.getState()).toMatchObject({
      screen: "result",
      room: { phase: "completed", restartConfirmedPlayerIds: [] }
    });

    controller.cancelRestart();
    expect(emit).toHaveBeenLastCalledWith("match:restart-request", {
      protocolVersion: PROTOCOL_VERSION,
      roomId: "room",
      confirm: false
    });
    expect(store.getState().room?.restartConfirmedPlayerIds).toEqual([]);
  });

  it("applies only newer room confirmation revisions", () => {
    const { store, controller } = setup();
    store.setState({ room: { ...room(5), restartConfirmedPlayerIds: ["p1"] } });
    controller.applyServerEvent("room:state", {
      ...room(4),
      restartConfirmedPlayerIds: []
    });
    expect(store.getState().room?.restartConfirmedPlayerIds).toEqual(["p1"]);

    controller.applyServerEvent("room:state", {
      ...room(6),
      restartConfirmedPlayerIds: ["p1"]
    });
    expect(store.getState().room?.restartConfirmedPlayerIds).toEqual(["p1"]);
    controller.applyServerEvent("room:state", {
      ...room(7),
      restartConfirmedPlayerIds: []
    });
    expect(store.getState().room?.restartConfirmedPlayerIds).toEqual([]);
  });

  it("does not send restart requests while disconnected or in an unsupported phase", () => {
    const { store, controller, emit } = setup();
    controller.confirmRestart();
    store.setState({ connection: "connected", room: room() });
    controller.confirmRestart();
    controller.cancelRestart();
    store.setState({ room: { ...room(), phase: "aborted" } });
    controller.confirmRestart();
    expect(emit).not.toHaveBeenCalled();
  });

  it("returns to lobby on ROOM_NOT_FOUND and clears credentials", () => {
    const { store, controller, clearRoomSession } = setup();
    store.setState({ screen: "room", room: room() });
    controller.applyServerEvent("protocol:error", {
      protocolVersion: PROTOCOL_VERSION,
      code: "ROOM_NOT_FOUND",
      message: "Room not found",
      retryable: false
    });
    expect(store.getState().screen).toBe("lobby");
    expect(clearRoomSession).toHaveBeenCalled();
  });

  it("keeps retryable errors in the current room", () => {
    const { store, controller } = setup();
    store.setState({ screen: "room", room: room() });
    controller.applyServerEvent("protocol:error", {
      protocolVersion: PROTOCOL_VERSION,
      code: "RATE_LIMITED",
      message: "Slow down",
      retryable: true
    });
    expect(store.getState()).toMatchObject({ screen: "room", error: { code: "RATE_LIMITED" } });
  });

  it("emits room:select-character with the chosen character", () => {
    const { store, controller, emit } = setup();
    store.setState({ room: room() });
    controller.selectCharacter("ice-adventurer");
    expect(emit).toHaveBeenCalledWith("room:select-character", {
      protocolVersion: PROTOCOL_VERSION,
      roomId: "room",
      character: "ice-adventurer"
    });
  });

  it("does not emit a character selection without a room", () => {
    const { controller, emit } = setup();
    controller.selectCharacter("fire-3d");
    expect(emit).not.toHaveBeenCalled();
  });
});
