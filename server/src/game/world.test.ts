import { describe, expect, it } from "vitest";
import {
  GameEventSchema,
  GameFullStateSchema,
  GameSnapshotSchema,
  PROTOCOL_VERSION,
  computeLevelHash,
  type GameEvent,
  type Level,
  type PlayerInput,
  type ValidatedLevel
} from "@forest-ice-fire/shared";
import { AuthoritativeWorld, type WorldPlayerOptions } from "./world.js";

function makeLevel(overrides: Partial<Level> = {}): Level {
  return {
    id: "test-level",
    theme: "forest",
    version: 1,
    worldWidth: 600,
    worldHeight: 400,
    spawns: { fire: { x: 10, y: 70 }, ice: { x: 250, y: 70 } },
    platforms: [
      { id: "floor", x: 0, y: 100, width: 600, height: 20, oneWay: false, material: "ground" }
    ],
    hazards: [],
    gems: [
      { id: "fire-gem", element: "fire", x: 40, y: 84 },
      { id: "ice-gem", element: "ice", x: 350, y: 84 }
    ],
    checkpoints: [],
    exits: [
      { id: "fire-exit", element: "fire", x: 20, y: 60, width: 20, height: 40 },
      { id: "ice-exit", element: "ice", x: 260, y: 60, width: 20, height: 40 }
    ],
    decorations: [],
    teachingHints: [],
    suggestedPacing: "tutorial",
    ...overrides
  };
}

function makeWorld(level?: Level, players?: readonly WorldPlayerOptions[]): AuthoritativeWorld {
  const resolvedLevel = level ?? makeLevel();
  const validated: ValidatedLevel = { level: resolvedLevel, hash: computeLevelHash(resolvedLevel) };
  return new AuthoritativeWorld(
    "room-1",
    validated,
    "run-1",
    "attempt-1",
    players ?? [
      { playerId: "fire-player", element: "fire", position: resolvedLevel.spawns.fire },
      { playerId: "ice-player", element: "ice", position: resolvedLevel.spawns.ice }
    ]
  );
}

function input(
  world: AuthoritativeWorld,
  playerId: string,
  inputSeq: number,
  overrides: Partial<PlayerInput> = {}
): PlayerInput {
  return {
    protocolVersion: PROTOCOL_VERSION,
    roomId: world.roomId,
    playerId,
    connectionEpoch: 0,
    inputSeq,
    axis: 0,
    jumpHeld: false,
    jumpPressId: 0,
    ...overrides
  };
}

function advance(world: AuthoritativeWorld, ticks: number): void {
  for (let tick = 0; tick < ticks; tick += 1) world.tick();
}

function startPlaying(world: AuthoritativeWorld): void {
  world.start(0);
  advance(world, 180);
  expect(world.phase).toBe("playing");
}

function eventKinds(events: readonly GameEvent[]): string[] {
  return events.map((event) => event.kind);
}

describe("AuthoritativeWorld", () => {
  it("requires exactly one player per element and distinct player ids", () => {
    const level = makeLevel();
    expect(() => makeWorld(level, [])).toThrow(/exactly two/);
    expect(() =>
      makeWorld(level, [
        { playerId: "a", element: "fire", position: level.spawns.fire },
        { playerId: "b", element: "fire", position: level.spawns.ice }
      ])
    ).toThrow(/distinct ids/);
  });

  it("counts down for exactly 180 ticks without simulating and acknowledges input immediately", () => {
    const world = makeWorld();
    world.start(1234);
    world.acceptInput("fire-player", input(world, "fire-player", 7, { axis: -1 }), 0);

    expect(world.snapshot.players[0]?.ackInputSeq).toBe(7);
    expect(world.snapshot.players[0]?.facing).toBe(-1);
    advance(world, 179);
    expect(world.phase).toBe("countdown");
    expect(world.serverTick).toBe(179);
    expect(world.elapsedTicks).toBe(0);
    expect(world.snapshot.players[0]).toMatchObject({ x: 10, y: 70, vx: 0, vy: 0 });

    world.tick();
    expect(world.phase).toBe("playing");
    expect(world.elapsedTicks).toBe(0);
    expect(world.snapshot.players[0]).toMatchObject({ x: 10, y: 70, vx: 0, vy: 0 });
    world.tick();
    expect(world.elapsedTicks).toBe(1);
    expect(world.snapshot.players[0]?.vx).toBeCloseTo(-220, 0);
  });

  it("exposes the remaining countdown ticks in every snapshot", () => {
    const world = makeWorld();
    world.start(0);
    expect(world.snapshot).toMatchObject({ phase: "countdown", countdownTicks: 180 });
    advance(world, 60);
    expect(world.snapshot.countdownTicks).toBe(120);
    advance(world, 120);
    expect(world.snapshot).toMatchObject({ phase: "playing", countdownTicks: 0 });
  });

  it("produces identical snapshots for identical input and serializes full state", () => {
    const first = makeWorld();
    const second = makeWorld();
    startPlaying(first);
    startPlaying(second);

    for (let tick = 0; tick < 90; tick += 1) {
      const fireInput = input(first, "fire-player", tick + 1, {
        axis: tick < 20 ? 1 : tick < 40 ? -1 : 0,
        jumpHeld: tick >= 10 && tick < 24,
        jumpPressId: tick === 10 ? 1 : 0
      });
      first.acceptInput("fire-player", fireInput, tick);
      second.acceptInput("fire-player", fireInput, tick);
      first.tick();
      second.tick();
    }

    expect(second.snapshot).toEqual(first.snapshot);
    expect(second.fullState("resync")).toEqual(first.fullState("resync"));
    expect(GameSnapshotSchema.parse(first.snapshot)).toEqual(first.snapshot);
    expect(GameFullStateSchema.parse(first.fullState("resync"))).toEqual(first.fullState("resync"));
  });

  it("consumes each monotonic jumpPressId only once", () => {
    const world = makeWorld();
    startPlaying(world);
    advance(world, 1);
    world.acceptInput(
      "fire-player",
      input(world, "fire-player", 1, { jumpHeld: true, jumpPressId: 4 }),
      0
    );
    world.tick();
    expect(world.snapshot.players[0]?.vy).toBeLessThan(0);

    advance(world, 50);
    expect(world.snapshot.players[0]?.grounded).toBe(true);
    world.acceptInput(
      "fire-player",
      input(world, "fire-player", 2, { jumpHeld: true, jumpPressId: 4 }),
      0
    );
    world.tick();
    expect(world.snapshot.players[0]?.vy).toBe(0);

    world.acceptInput(
      "fire-player",
      input(world, "fire-player", 3, { jumpHeld: true, jumpPressId: 5 }),
      0
    );
    world.tick();
    expect(world.snapshot.players[0]?.vy).toBeLessThan(0);
  });

  it.each([
    { element: "fire", kind: "lava" },
    { element: "ice", kind: "water" }
  ] as const)("grants $element immunity to $kind", ({ element, kind }) => {
    const spawn = { x: 10, y: 70 };
    const other = element === "fire" ? "ice" : "fire";
    const level = makeLevel({
      spawns: { fire: { x: 250, y: 70 }, ice: { x: 250, y: 70 }, [element]: spawn },
      hazards: [{ id: "immune-hazard", kind, x: 0, y: 90, width: 100, height: 10 }]
    });
    const world = makeWorld(level, [
      { playerId: element, element, position: spawn },
      { playerId: other, element: other, position: level.spawns[other] }
    ]);
    startPlaying(world);
    advance(world, 10);

    expect(world.snapshot.players[0]).toMatchObject({ alive: true, deaths: 0 });
    expect(world.drainEvents().some((event) => event.kind === "player-died")).toBe(false);
  });

  it("kills both elements on spikes and respawns after 60 ticks", () => {
    const level = makeLevel({
      spawns: { fire: { x: 10, y: 70 }, ice: { x: 250, y: 70 } },
      hazards: [
        { id: "fire-spikes", kind: "spikes", x: 0, y: 90, width: 60, height: 10 },
        { id: "ice-spikes", kind: "spikes", x: 200, y: 90, width: 60, height: 10 }
      ]
    });
    const world = makeWorld(level);
    startPlaying(world);
    world.tick();

    expect(world.snapshot.players[0]).toMatchObject({ alive: false, deaths: 1 });
    expect(world.snapshot.players[1]).toMatchObject({ alive: false, deaths: 1 });
    expect(world.drainEvents().filter((event) => event.kind === "player-died")).toHaveLength(2);

    advance(world, 59);
    expect(world.snapshot.players[0]?.alive).toBe(false);
    world.tick();
    expect(world.snapshot.players[0]).toMatchObject({
      alive: true,
      invulnerableTicks: 60,
      x: 10,
      y: 70
    });
    expect(world.drainEvents()).toContainEqual(
      expect.objectContaining({
        kind: "player-respawned",
        playerId: "fire-player",
        checkpointId: null
      })
    );
  });

  it("treats falling below world height plus 128 as fatal", () => {
    const level = makeLevel({
      worldHeight: 120,
      platforms: [],
      spawns: { fire: { x: 10, y: 20 }, ice: { x: 250, y: 20 } },
      hazards: [],
      gems: [
        { id: "fire-gem", element: "fire", x: 10, y: 20 },
        { id: "ice-gem", element: "ice", x: 250, y: 20 }
      ]
    });
    const world = makeWorld(level);
    startPlaying(world);
    advance(world, 60);

    expect(world.snapshot.players[0]).toMatchObject({ alive: false, deaths: 1 });
    expect(world.drainEvents()).toContainEqual(
      expect.objectContaining({ kind: "player-died", playerId: "fire-player", cause: "fall" })
    );
  });

  it("collects only matching gems and respawns at the latest activated checkpoint", () => {
    const level = makeLevel({
      checkpoints: [
        { id: "fire-checkpoint", element: "fire", x: 50, y: 70, width: 20, height: 30 }
      ],
      gems: [
        { id: "fire-gem", element: "fire", x: 28, y: 84 },
        { id: "ice-gem", element: "ice", x: 350, y: 84 }
      ],
      hazards: [{ id: "spikes", kind: "spikes", x: 160, y: 90, width: 40, height: 10 }]
    });
    const world = makeWorld(level);
    startPlaying(world);
    world.drainEvents();
    world.acceptInput("fire-player", input(world, "fire-player", 1, { axis: 1 }), 0);
    advance(world, 45);

    expect(world.snapshot.collectedGemIds).toEqual(["fire-gem"]);
    expect(world.snapshot.activatedCheckpointIds).toEqual(["fire-checkpoint"]);
    expect(world.snapshot.players[0]).toMatchObject({ alive: false, deaths: 1 });
    const events = world.drainEvents();
    expect(
      eventKinds(
        events.filter((event) => event.kind !== "exit-armed" && event.kind !== "exit-disarmed")
      )
    ).toEqual(["gem-collected", "checkpoint-activated", "player-died"]);
    for (const event of events) expect(GameEventSchema.parse(event)).toEqual(event);
    world.acceptInput("fire-player", input(world, "fire-player", 2), 0);
    const deathEvent = events.find((event) => event.kind === "player-died");
    if (!deathEvent) throw new Error("Expected a player-died event");
    advance(world, 60 - (world.serverTick - deathEvent.serverTick));

    expect(world.snapshot.players[0]).toMatchObject({
      alive: true,
      x: 50,
      y: 70,
      invulnerableTicks: 60
    });
    expect(world.drainEvents()).toContainEqual(
      expect.objectContaining({
        kind: "player-respawned",
        checkpointId: "fire-checkpoint"
      })
    );
    expect(world.snapshot.collectedGemIds).toEqual(["fire-gem"]);
  });

  it("requires every player to collect all of their own gems before exits count", () => {
    const level = makeLevel({
      gems: [
        { id: "fire-gem", element: "fire", x: 10, y: 84 },
        { id: "ice-gem", element: "ice", x: 450, y: 84 }
      ]
    });
    const world = makeWorld(level);
    startPlaying(world);
    world.drainEvents();

    advance(world, 90);
    expect(world.snapshot.collectedGemIds).toEqual(["fire-gem"]);
    expect(world.snapshot.exitHoldTicks).toEqual([60, 0]);
    expect(world.phase).toBe("playing");
    expect(eventKinds(world.drainEvents())).toEqual(["gem-collected", "exit-armed", "exit-armed"]);

    world.acceptInput("ice-player", input(world, "ice-player", 1, { axis: 1 }), 0);
    advance(world, 60);
    expect(world.snapshot.collectedGemIds).toEqual(["fire-gem", "ice-gem"]);
    expect(world.snapshot.exitHoldTicks).toEqual([12, 0]);
    world.acceptInput("ice-player", input(world, "ice-player", 2, { axis: -1 }), 0);
    advance(world, 60);
    expect(world.snapshot.exitHoldTicks).toEqual([60, 11]);
    expect(world.phase).toBe("playing");
    world.drainEvents();

    world.acceptInput("ice-player", input(world, "ice-player", 3), 0);
    advance(world, 48);
    expect(world.phase).toBe("playing");
    expect(world.snapshot.exitHoldTicks).toEqual([60, 59]);
    world.tick();
    expect(world.phase).toBe("level-cleared");
  });

  it("resets exit holds when a player dies", () => {
    const level = makeLevel({
      gems: [
        { id: "fire-gem", element: "fire", x: 10, y: 70 },
        { id: "ice-gem", element: "ice", x: 250, y: 70 }
      ],
      hazards: [{ id: "exit-spikes", kind: "spikes", x: 0, y: 40, width: 60, height: 10 }]
    });
    const world = makeWorld(level);
    startPlaying(world);
    advance(world, 20);
    expect(world.snapshot.collectedGemIds).toEqual(["fire-gem", "ice-gem"]);
    expect(world.snapshot.exitHoldTicks).toEqual([20, 20]);
    world.acceptInput(
      "fire-player",
      input(world, "fire-player", 1, { jumpHeld: true, jumpPressId: 1 }),
      0
    );
    advance(world, 8);
    expect(world.snapshot.players[0]).toMatchObject({ alive: false, deaths: 1 });
    expect(world.snapshot.exitHoldTicks).toEqual([0, 28]);

    advance(world, 52);
    expect(world.phase).toBe("playing");
    expect(world.snapshot.players[0]).toMatchObject({ alive: false, deaths: 1 });
    expect(world.snapshot.exitHoldTicks).toEqual([0, 60]);
  });

  it("requires both exits to be held for 60 consecutive ticks", () => {
    const level = makeLevel({
      gems: [
        { id: "fire-gem", element: "fire", x: 10, y: 84 },
        { id: "ice-gem", element: "ice", x: 250, y: 84 }
      ]
    });
    const world = makeWorld(level);
    startPlaying(world);
    advance(world, 30);
    expect(world.snapshot.collectedGemIds).toEqual(["fire-gem", "ice-gem"]);
    expect(world.snapshot.exitHoldTicks).toEqual([30, 30]);
    expect(eventKinds(world.drainEvents())).toEqual([
      "gem-collected",
      "gem-collected",
      "exit-armed",
      "exit-armed"
    ]);

    world.acceptInput("fire-player", input(world, "fire-player", 1, { axis: -1 }), 0);
    advance(world, 6);
    expect(world.snapshot.exitHoldTicks).toEqual([0, 36]);
    expect(world.phase).toBe("playing");
    expect(eventKinds(world.drainEvents())).toEqual(["exit-disarmed"]);

    world.acceptInput("fire-player", input(world, "fire-player", 2, { axis: 1 }), 0);
    advance(world, 6);
    expect(world.snapshot.exitHoldTicks[0]).toBe(6);
    world.acceptInput("fire-player", input(world, "fire-player", 3), 0);
    advance(world, 53);
    expect(world.phase).toBe("playing");
    expect(world.snapshot.exitHoldTicks).toEqual([59, 60]);
    world.tick();
    expect(world.phase).toBe("level-cleared");
    expect(world.snapshot.exitHoldTicks).toEqual([60, 60]);
    expect(GameSnapshotSchema.parse(world.snapshot)).toEqual(world.snapshot);
    expect(GameFullStateSchema.parse(world.fullState("level-start")).phase).toBe("level-cleared");
  });

  it("freezes tick, elapsed time, physics, timers and holds while paused", () => {
    const world = makeWorld();
    startPlaying(world);
    expect(world.setPaused(false, "fire-player")).toBe(false);
    advance(world, 10);
    expect(world.setPaused(true, "ice-player")).toBe(true);
    const before = world.snapshot;
    const elapsedBefore = world.elapsedTicks;
    world.acceptInput("fire-player", input(world, "fire-player", 9, { axis: 1 }), 0);
    advance(world, 120);

    expect(world.phase).toBe("paused");
    expect(world.serverTick).toBe(before.serverTick);
    expect(world.elapsedTicks).toBe(elapsedBefore);
    expect(world.snapshot.players.map(({ x, y, vx, vy }) => ({ x, y, vx, vy }))).toEqual(
      before.players.map(({ x, y, vx, vy }) => ({ x, y, vx, vy }))
    );
    expect(world.snapshot.exitHoldTicks).toEqual(before.exitHoldTicks);
    expect(world.setPaused(true, "fire-player")).toBe(false);
    expect(world.setPaused(false, "unknown")).toBe(false);
    expect(world.setPaused(false, "ice-player")).toBe(true);
    world.tick();
    expect(world.elapsedTicks).toBe(elapsedBefore + 1);
    expect(world.snapshot.players[0]?.vx).toBeCloseTo(220, 0);
  });

  it("restarts the attempt with fresh state and preserves event sequence numbers", () => {
    const world = makeWorld(
      makeLevel({
        hazards: [{ id: "spikes", kind: "spikes", x: 160, y: 90, width: 40, height: 10 }]
      })
    );
    startPlaying(world);
    world.acceptInput(
      "fire-player",
      input(world, "fire-player", 4, { axis: 1, jumpPressId: 3 }),
      0
    );
    advance(world, 10);
    const lastEventSeq = world.lastEventSeq;
    expect(lastEventSeq).toBeGreaterThan(0);

    world.restart("attempt-2");
    expect(world.snapshot).toMatchObject({
      levelAttemptId: "attempt-2",
      serverTick: 0,
      phase: "countdown",
      collectedGemIds: [],
      activatedCheckpointIds: [],
      exitHoldTicks: [0, 0],
      pausedByPlayerId: null,
      lastEventSeq
    });
    expect(world.elapsedTicks).toBe(0);
    // inputSeq 在 connectionEpoch 内单调递增：重开当前关不归零 ack，
    // 否则客户端按 ack 裁剪预测历史时会错配。
    expect(world.snapshot.players[0]).toMatchObject({ x: 10, y: 70, deaths: 0, ackInputSeq: 4 });
    expect(GameSnapshotSchema.parse(world.snapshot)).toEqual(world.snapshot);
    advance(world, 180);
    expect(world.phase).toBe("playing");
  });

  it("drains gameplay events once and emits no room flow events", () => {
    const world = makeWorld();
    startPlaying(world);
    world.drainEvents();
    world.tick();
    const events = world.drainEvents();
    expect(eventKinds(events)).toEqual(["exit-armed", "exit-armed"]);
    expect(world.drainEvents()).toEqual([]);
    world.dispose();
    expect(world.drainEvents()).toEqual([]);
    expect(() => world.tick()).toThrow(/disposed/);
  });
});
