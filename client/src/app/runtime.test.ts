import { describe, expect, it, vi } from "vitest";
import {
  PROTOCOL_VERSION,
  getLevel,
  type GameEvent,
  type GameFullState,
  type RoomState
} from "@forest-ice-fire/shared";
import { createAppStore } from "./store";
import type { ScreenController } from "./screen-controller";
import { createRuntime } from "./runtime";
import { createInputSender } from "../input/sender";
import { PredictionController } from "../net/prediction";
import type { RenderFrame } from "../view/render-state";
import { createTestRoom } from "./test-fixtures";

function fullState(overrides: Partial<GameFullState> = {}): GameFullState {
  const level = getLevel("forest-01");
  return {
    protocolVersion: PROTOCOL_VERSION,
    roomId: "room",
    runId: "run",
    levelAttemptId: "attempt",
    levelId: level.level.id,
    levelHash: level.hash,
    serverTick: 0,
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
        connectionEpoch: 0
      }
    ],
    collectedGemIds: [],
    activatedCheckpointIds: [],
    exitHoldTicks: [0, 0],
    lastEventSeq: 0,
    pausedByPlayerId: null,
    reason: "join",
    ...overrides
  };
}

function setup() {
  let now = 1_700_000_000_000;
  const store = createAppStore({ connection: "connected", screen: "game", localPlayerId: "p1" });
  const emit = vi.fn();
  const connection = { emit };
  // Capture the sender's own 30Hz interval callback so tests can drive it explicitly.
  // Without this stub the sender uses the real setInterval, whose timer never fires
  // synchronously, so a regression in the screen gate would go undetected.
  let senderInterval: (() => void) | undefined;
  const senderClearInterval = vi.fn();
  const sender = createInputSender({
    roomId: "",
    playerId: "",
    emit: (input) => connection.emit("player:input", input),
    now: () => now,
    setInterval: (callback) => {
      senderInterval = callback;
      return 1 as unknown as ReturnType<typeof setInterval>;
    },
    clearInterval: senderClearInterval
  });
  const sampler = {
    sample: () => ({ axis: 1 as const, jumpHeld: false, jumpPressed: false }),
    clear: vi.fn(),
    dispose: vi.fn()
  };
  const prediction = new PredictionController();
  let tick: (() => void) | undefined;
  const registry = new Map<string, unknown>();
  const runtime = createRuntime({
    store,
    connection,
    screenController: {} as ScreenController,
    sampler,
    sender,
    prediction,
    game: {
      registry: { set: (key, value) => registry.set(key, value), get: (key) => registry.get(key) }
    },
    now: () => now,
    schedule: (callback) => {
      tick = callback;
      return 1 as unknown as ReturnType<typeof setInterval>;
    },
    cancel: vi.fn()
  });
  runtime.applyServerEvent("room:credentials", {
    protocolVersion: PROTOCOL_VERSION,
    roomId: "room",
    playerId: "p1",
    connectionEpoch: 1,
    reconnectToken: "a".repeat(20)
  });
  runtime.applyServerEvent("game:full-state", fullState({ serverTick: 120 }));
  return {
    store,
    emit,
    runtime,
    tick: () => tick?.(),
    registry,
    sampler,
    prediction,
    advance: (ms: number) => {
      now += ms;
    },
    fireSenderInterval: () => senderInterval?.()
  };
}

describe("runtime", () => {
  it("runs prediction independently and stops input while paused", () => {
    const { store, emit, runtime, tick, registry } = setup();
    tick();
    tick();
    expect(emit).toHaveBeenCalledWith(
      "player:input",
      expect.objectContaining({ inputSeq: 0, axis: 1 })
    );
    expect(registry.get("renderFrame")).toBeDefined();
    store.setState({ snapshot: fullState({ phase: "paused", pausedByPlayerId: "p2" }) });
    const count = emit.mock.calls.length;
    tick();
    expect(emit.mock.calls.length).toBe(count);
    runtime.dispose();
  });

  it("reconfigures the sender when rejoining the same room with a new player id", () => {
    const { store, emit, runtime, tick, advance, fireSenderInterval } = setup();
    store.setState({ screen: "room", room: createTestRoom() });
    store.setState({ localPlayerId: "p2" });
    runtime.applyServerEvent("room:credentials", {
      protocolVersion: PROTOCOL_VERSION,
      roomId: "room",
      playerId: "p2",
      connectionEpoch: 1,
      reconnectToken: "a".repeat(20)
    });
    store.setState({ screen: "game", snapshot: fullState() });
    advance(100);
    tick();
    fireSenderInterval();
    expect(emit).toHaveBeenLastCalledWith(
      "player:input",
      expect.objectContaining({ roomId: "room", playerId: "p2" })
    );
    runtime.dispose();
  });

  it("does not send movement from a waiting room with a stale playing snapshot", () => {
    const { store, emit, runtime, tick, advance, fireSenderInterval } = setup();
    store.setState({ screen: "room", room: createTestRoom() });
    runtime.applyServerEvent("game:snapshot", fullState({ serverTick: 121, phase: "playing" }));
    advance(100);
    tick();
    // Drive the sender's own 30Hz timer: a missing screen gate would let this
    // callback dispatch a player:input even though predictionTick is gated.
    fireSenderInterval();
    const inputs = emit.mock.calls.filter(([event]) => event === "player:input");
    expect(inputs).toEqual([]);
    runtime.dispose();
  });

  it("resumes input only after returning to the game screen", () => {
    const { store, emit, runtime, tick, advance, fireSenderInterval } = setup();
    store.setState({ screen: "room" });
    runtime.applyServerEvent("game:snapshot", fullState({ serverTick: 121, phase: "playing" }));
    advance(100);
    tick();
    fireSenderInterval();
    expect(emit.mock.calls.some(([event]) => event === "player:input")).toBe(false);
    store.setState({ screen: "game" });
    advance(100);
    tick();
    fireSenderInterval();
    expect(emit.mock.calls.some(([event]) => event === "player:input")).toBe(true);
    runtime.dispose();
  });

  it("stops input and prediction during level transition, then resumes on a new level", () => {
    const { store, emit, runtime, tick, registry, sampler, prediction } = setup();
    tick();
    const inputCount = emit.mock.calls.length;
    const step = vi.spyOn(prediction, "step");
    const reset = vi.spyOn(prediction, "reset");

    runtime.applyServerEvent("match:level-cleared", {
      protocolVersion: PROTOCOL_VERSION,
      roomId: "room",
      runId: "run",
      levelAttemptId: "attempt",
      levelId: "forest-01",
      elapsedTicks: 120,
      nextLevelId: "ice-cave-01"
    });
    tick();
    expect(sampler.clear).toHaveBeenCalled();
    expect(step).not.toHaveBeenCalled();
    expect(emit.mock.calls.length).toBe(inputCount);

    const nextLevel = getLevel("ice-cave-01");
    runtime.applyServerEvent("game:full-state", {
      ...fullState({
        levelAttemptId: "next-attempt",
        levelId: nextLevel.level.id,
        levelHash: nextLevel.hash,
        serverTick: 0,
        phase: "countdown",
        reason: "level-start"
      }),
      players: fullState().players.map((player) => ({ ...player, ackInputSeq: 0 }))
    });
    store.setState({ screen: "countdown" });
    expect(reset).toHaveBeenCalled();
    tick();
    expect(emit.mock.calls.length).toBe(inputCount);
    expect(registry.get("renderFrame")).toMatchObject({ level: { id: "ice-cave-01" } });

    runtime.applyServerEvent("game:full-state", {
      ...fullState({
        levelAttemptId: "next-attempt",
        levelId: nextLevel.level.id,
        levelHash: nextLevel.hash,
        serverTick: 181,
        reason: "level-start"
      }),
      players: fullState().players.map((player) => ({ ...player, ackInputSeq: 0 }))
    });
    store.setState({ screen: "game" });
    tick();
    expect(emit.mock.calls.length).toBe(inputCount + 1);
    expect(emit).toHaveBeenLastCalledWith(
      "player:input",
      expect.objectContaining({ inputSeq: 1, axis: 1 })
    );
    runtime.dispose();
  });

  it("keeps input sequences increasing without treating match ticks as Unix time", () => {
    const { emit, runtime, tick, advance } = setup();
    tick();
    advance(34);
    tick();
    expect(
      emit.mock.calls
        .filter(([event]) => event === "player:input")
        .map(([, input]) => input.inputSeq)
    ).toEqual([0, 1]);
    expect(emit).not.toHaveBeenCalledWith("sync:resync-request", expect.anything());
    runtime.dispose();
  });

  it("preserves input sequences and pending prediction across same-epoch resync", () => {
    const { emit, runtime, tick, advance } = setup();
    tick();
    advance(34);
    tick();
    runtime.applyServerEvent("game:full-state", fullState({ serverTick: 122, reason: "resync" }));
    advance(34);
    tick();
    expect(
      emit.mock.calls
        .filter(([event]) => event === "player:input")
        .map(([, input]) => input.inputSeq)
    ).toEqual([0, 1, 2]);
    expect(emit).not.toHaveBeenCalledWith("sync:resync-request", expect.anything());
    runtime.dispose();
  });

  it("resets input sequences only when the connection epoch changes", () => {
    const { emit, runtime, tick, advance } = setup();
    tick();
    const state = fullState({ serverTick: 121, reason: "reconnect" });
    state.players[0] = { ...state.players[0]!, connectionEpoch: 2, ackInputSeq: 0 };
    runtime.applyServerEvent("game:full-state", state);
    advance(34);
    tick();
    expect(
      emit.mock.calls
        .filter(([event]) => event === "player:input")
        .map(([, input]) => input.inputSeq)
    ).toEqual([0, 0]);
    runtime.dispose();
  });

  it("does not expire snapshots after a long pause", () => {
    const { store, emit, runtime, tick, advance } = setup();
    tick();
    runtime.applyServerEvent("match:paused", {
      protocolVersion: PROTOCOL_VERSION,
      roomId: "room",
      runId: "run",
      pausedByPlayerId: "p2",
      serverTick: 120
    });
    store.setState({ snapshot: fullState({ serverTick: 120, phase: "paused" }) });
    advance(5000);
    tick();
    runtime.applyServerEvent("match:resumed", {
      protocolVersion: PROTOCOL_VERSION,
      roomId: "room",
      runId: "run",
      resumedByPlayerId: "p2",
      serverTick: 120
    });
    store.setState({ snapshot: fullState({ serverTick: 120 }) });
    runtime.applyServerEvent("game:snapshot", fullState({ serverTick: 121 }));
    tick();
    expect(emit).not.toHaveBeenCalledWith("sync:resync-request", expect.anything());
    expect(
      emit.mock.calls
        .filter(([event]) => event === "player:input")
        .map(([, input]) => input.inputSeq)
    ).toEqual([0, 1]);
    runtime.dispose();
  });

  it("ignores a snapshot carrying a stale connection epoch instead of rolling the epoch back", () => {
    const { emit, runtime, tick, advance } = setup();
    tick();
    const stale = fullState({ serverTick: 121 });
    stale.players[0] = { ...stale.players[0]!, connectionEpoch: 0, ackInputSeq: 0 };
    runtime.applyServerEvent("game:snapshot", stale);
    advance(34);
    tick();
    // Epoch must stay at the credentials value (1); a rollback to 0 would make every
    // subsequent input fail server-side with STALE_EPOCH.
    expect(
      emit.mock.calls
        .filter(([event]) => event === "player:input")
        .map(([, input]) => input.connectionEpoch)
    ).toEqual([1, 1]);
    runtime.dispose();
  });

  it("ignores duplicate and older snapshots without rewinding prediction", () => {
    const { runtime, tick, prediction } = setup();
    tick();
    const advanced = prediction.hiddenState.position.x;
    runtime.applyServerEvent("game:snapshot", fullState({ serverTick: 120 }));
    runtime.applyServerEvent("game:snapshot", fullState({ serverTick: 119 }));
    expect(prediction.hiddenState.position.x).toBe(advanced);
    runtime.dispose();
  });

  it("retries a resync request after a timeout when the server never answers", () => {
    const { emit, runtime, advance } = setup();
    const gap = (eventSeq: number): GameEvent => ({
      protocolVersion: PROTOCOL_VERSION,
      roomId: "room",
      runId: "run",
      levelAttemptId: "attempt",
      eventSeq,
      serverTick: 1,
      kind: "gem-collected",
      playerId: "p1",
      gemId: "gem"
    });
    runtime.applyServerEvent("game:event", gap(2));
    expect(emit).toHaveBeenCalledTimes(1);
    runtime.applyServerEvent("game:event", gap(5));
    expect(emit).toHaveBeenCalledTimes(1);
    advance(2_001);
    runtime.applyServerEvent("game:event", gap(8));
    expect(emit).toHaveBeenCalledTimes(2);
    runtime.dispose();
  });

  it("carries each room player's chosen character into the render frame", () => {
    const { store, tick, registry, runtime } = setup();
    const room: RoomState = {
      protocolVersion: PROTOCOL_VERSION,
      roomId: "room",
      roomCode: "ABC234",
      revision: 1,
      phase: "playing",
      hostPlayerId: "p1",
      levelId: "forest-01",
      players: [
        {
          playerId: "p1",
          displayName: "Alice",
          element: "fire",
          character: "fire-female",
          ready: true,
          connectionState: "connected",
          connectionEpoch: 1
        },
        {
          playerId: "p2",
          displayName: "Bob",
          element: "ice",
          character: "ice-3d",
          ready: true,
          connectionState: "connected",
          connectionEpoch: 0
        }
      ],
      restartConfirmedPlayerIds: [],
      reconnectCountdownMs: null
    };
    store.setState({ room });
    tick();
    const frame = registry.get("renderFrame") as RenderFrame;
    expect(
      frame.players.map((player) => [player.playerId, player.character, player.element])
    ).toEqual([
      ["p1", "fire-female", "fire"],
      ["p2", "ice-3d", "ice"]
    ]);
    runtime.dispose();
  });

  it("requests full-state on event gaps", () => {
    const { emit, runtime } = setup();
    runtime.applyServerEvent("game:event", {
      protocolVersion: PROTOCOL_VERSION,
      roomId: "room",
      runId: "run",
      levelAttemptId: "attempt",
      eventSeq: 2,
      serverTick: 1,
      kind: "gem-collected",
      playerId: "p1",
      gemId: "gem"
    } as GameEvent);
    expect(emit).toHaveBeenCalledWith(
      "sync:resync-request",
      expect.objectContaining({ reason: "event-gap", roomId: "room" })
    );
  });
});
