import { describe, expect, it, vi } from "vitest";
import { getLevel, type GameEvent, type GameFullState } from "@forest-ice-fire/shared";
import { createAppStore } from "./store";
import type { ScreenController } from "./screen-controller";
import { createRuntime } from "./runtime";
import { createInputSender } from "../input/sender";
import { PredictionController } from "../net/prediction";

function fullState(overrides: Partial<GameFullState> = {}): GameFullState {
  const level = getLevel("forest-01");
  return {
    protocolVersion: 1,
    roomId: "room",
    runId: "run",
    levelAttemptId: "attempt",
    levelId: level.level.id,
    levelHash: level.hash,
    serverTick: 0,
    phase: "playing",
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
  const sender = createInputSender({
    roomId: "",
    playerId: "",
    emit: (input) => connection.emit("player:input", input),
    now: () => now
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
    protocolVersion: 1,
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
    advance: (ms: number) => {
      now += ms;
    }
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
      protocolVersion: 1,
      roomId: "room",
      runId: "run",
      pausedByPlayerId: "p2",
      serverTick: 120
    });
    store.setState({ snapshot: fullState({ serverTick: 120, phase: "paused" }) });
    advance(5000);
    tick();
    runtime.applyServerEvent("match:resumed", {
      protocolVersion: 1,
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

  it("requests full-state on event gaps", () => {
    const { emit, runtime } = setup();
    runtime.applyServerEvent("game:event", {
      protocolVersion: 1,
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
