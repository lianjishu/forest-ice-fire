import { describe, expect, it } from "vitest";
import {
  RECONNECT_GRACE_MS,
  RECONNECT_COUNTDOWN_MS,
  TICK_MS,
  LEVELS,
  PROTOCOL_VERSION,
  parseServerEvent,
  type Level,
  type PlayerInput,
  type ServerEventName,
  type ServerEventPayloads
} from "@forest-ice-fire/shared";
import { AuthoritativeWorld } from "../game/world.js";
import { RoomError, RoomManager, type RoomEmitter } from "./room.js";

class FakeClock {
  private time = 1_000;

  now(): number {
    return this.time;
  }

  advance(ms: number): void {
    this.time += ms;
  }
}

interface EmittedEvent {
  event: ServerEventName;
  payload: ServerEventPayloads[ServerEventName];
  target?: string | undefined;
}

function setup(levels: readonly Level[] = LEVELS) {
  const clock = new FakeClock();
  const events: EmittedEvent[] = [];
  const emitter: RoomEmitter = {
    emit(event, payload, target) {
      events.push({ event, payload, target });
    }
  };
  const manager = new RoomManager(emitter, clock, levels);
  const host = manager.create({
    playerId: "host",
    displayName: "Host",
    preferredElement: "fire",
    socketId: "host-socket"
  });
  const guest = manager.join({
    roomCode: host.roomCode,
    playerId: "guest",
    displayName: "Guest",
    preferredElement: "ice",
    socketId: "guest-socket"
  });
  return { clock, events, manager, host, guest };
}

function startMatch(room: ReturnType<typeof setup>["host"]): void {
  room.setReady("host", true);
  room.setReady("guest", true);
  room.startMatch();
}

function advanceTicks(
  room: ReturnType<typeof setup>["host"],
  clock: FakeClock,
  ticks: number
): void {
  for (let tick = 0; tick < ticks; tick += 1) {
    clock.advance(TICK_MS);
    room.tick();
  }
}

function makeInput(
  room: ReturnType<typeof setup>["host"],
  playerId: string,
  inputSeq: number,
  overrides: Partial<PlayerInput> = {}
): PlayerInput {
  return {
    protocolVersion: PROTOCOL_VERSION,
    roomId: room.roomId,
    playerId,
    connectionEpoch: 0,
    inputSeq,
    axis: 0,
    jumpHeld: false,
    jumpPressId: 0,
    ...overrides
  };
}

function makeRestartLevel(id = "forest-01"): Level {
  return {
    id,
    theme: "forest",
    version: 1,
    worldWidth: 400,
    worldHeight: 700,
    spawns: { fire: { x: 40, y: 610 }, ice: { x: 80, y: 610 } },
    platforms: [
      { id: "ground", x: 0, y: 640, width: 400, height: 32, oneWay: false, material: "ground" }
    ],
    hazards: [],
    gems: [
      { id: "fire-gem-start", element: "fire", x: 40, y: 600 },
      { id: "fire-gem-exit", element: "fire", x: 140, y: 600 },
      { id: "ice-gem", element: "ice", x: 80, y: 600 }
    ],
    checkpoints: [],
    exits: [
      { id: "fire-exit", element: "fire", x: 80, y: 580, width: 300, height: 60 },
      { id: "ice-exit", element: "ice", x: 80, y: 580, width: 300, height: 60 }
    ],
    decorations: [],
    teachingHints: [],
    suggestedPacing: "tutorial"
  };
}

function completeLevel(room: ReturnType<typeof setup>["host"], clock: FakeClock): void {
  advanceTicks(room, clock, 180);
  room.acceptInput("host", makeInput(room, "host", 1, { axis: 1 }));
  room.acceptInput("guest", makeInput(room, "guest", 1, { axis: 1 }));
  for (let tick = 0; tick < 52; tick += 1) {
    clock.advance(TICK_MS);
    room.tick();
    if (tick === 40) room.acceptInput("guest", makeInput(room, "guest", 2));
  }
  room.acceptInput("host", makeInput(room, "host", 2));
  for (let tick = 0; tick < 100 && room.phase !== "completed"; tick += 1) {
    clock.advance(TICK_MS);
    room.tick();
  }
}

function expectValidEvents(events: EmittedEvent[]): void {
  for (const emitted of events) {
    expect(parseServerEvent(emitted.event, emitted.payload)).toEqual(emitted.payload);
  }
}

describe("Room", () => {
  it("enforces capacity, element selection, and the two-player ready gate", () => {
    const { manager, host, events } = setup();
    expect(host.phase).toBe("waiting");
    expect(() =>
      manager.join({
        roomCode: host.roomCode,
        playerId: "third",
        displayName: "Third",
        preferredElement: "fire",
        socketId: "third-socket"
      })
    ).toThrow(/two players/);
    expect(() => host.selectElement("guest", "fire")).toThrow(/taken/);

    host.setReady("host", true);
    expect(host.phase).toBe("waiting");
    host.setReady("guest", true);
    expect(host.phase).toBe("ready");
    host.startMatch();
    expect(host.phase).toBe("countdown");
    expect(host.world?.phase).toBe("countdown");
    expectValidEvents(events);
  });

  it("starts a 180-tick countdown, acknowledges input immediately, then simulates", () => {
    const { host, clock, events } = setup();
    startMatch(host);
    host.acceptInput("host", makeInput(host, "host", 1, { axis: -1 }));

    expect(host.world?.snapshot.players[0]).toMatchObject({
      ackInputSeq: 1,
      facing: -1,
      x: host.world?.level.level.spawns.fire.x,
      y: host.world?.level.level.spawns.fire.y,
      vx: 0,
      vy: 0
    });
    advanceTicks(host, clock, 179);
    expect(host.phase).toBe("countdown");
    expect(host.world?.elapsedTicks).toBe(0);
    advanceTicks(host, clock, 1);
    expect(host.phase).toBe("playing");
    expect(host.world?.elapsedTicks).toBe(0);
    advanceTicks(host, clock, 1);
    expect(host.world?.elapsedTicks).toBe(1);
    expect(host.world?.snapshot.players[0]?.vx).toBeCloseTo(-220, 0);
    expectValidEvents(events);
  });

  it("broadcasts countdown snapshots whose countdown decreases before play starts", () => {
    const { host, clock, events } = setup();
    startMatch(host);
    events.length = 0;
    advanceTicks(host, clock, 6);

    const snapshots = events
      .filter(({ event }) => event === "game:snapshot")
      .map(({ payload }) => payload as ServerEventPayloads["game:snapshot"]);
    expect(snapshots.length).toBeGreaterThan(0);
    expect(snapshots.every((snapshot) => snapshot.phase === "countdown")).toBe(true);
    // 20 Hz cadence: ticks 3 and 6 carry 177 and 174 remaining ticks.
    expect(snapshots.map((snapshot) => snapshot.countdownTicks)).toEqual([177, 174]);

    advanceTicks(host, clock, 174);
    expect(host.phase).toBe("playing");
    const playingSnapshot = events
      .filter(({ event }) => event === "game:snapshot")
      .map(({ payload }) => payload as ServerEventPayloads["game:snapshot"])
      .find((snapshot) => snapshot.phase === "playing");
    expect(playingSnapshot?.countdownTicks).toBe(0);
    expectValidEvents(events);
  });

  it("applies contiguous input in order, ignores duplicates, and rejects stale epochs", () => {
    const { host, clock } = setup();
    startMatch(host);
    advanceTicks(host, clock, 180);

    host.acceptInput("host", makeInput(host, "host", 2, { axis: 1 }));
    expect(host.world?.snapshot.players[0]?.ackInputSeq).toBe(0);
    host.acceptInput("host", makeInput(host, "host", 1, { axis: -1 }));
    expect(host.world?.snapshot.players[0]?.ackInputSeq).toBe(2);
    expect(host.world?.snapshot.players[0]?.facing).toBe(1);

    host.acceptInput("host", makeInput(host, "host", 1, { axis: -1 }));
    expect(host.world?.snapshot.players[0]?.ackInputSeq).toBe(2);
    expect(host.world?.snapshot.players[0]?.facing).toBe(1);
    expect(() =>
      host.acceptInput("host", makeInput(host, "host", 3, { connectionEpoch: 1 }))
    ).toThrow(expect.objectContaining({ code: "STALE_EPOCH" }));
  });

  it("continues accepting contiguous input after a same-epoch full-state resync", () => {
    const { host, clock, events } = setup();
    startMatch(host);
    advanceTicks(host, clock, 180);
    host.acceptInput("host", makeInput(host, "host", 1));
    host.sendFullState("resync");
    host.acceptInput("host", makeInput(host, "host", 2, { axis: 1 }));
    expect(host.world?.snapshot.players[0]).toMatchObject({ ackInputSeq: 2, facing: 1 });
    expect(events).toContainEqual(
      expect.objectContaining({
        event: "game:full-state",
        payload: expect.objectContaining({ reason: "resync" })
      })
    );
    expectValidEvents(events);
  });

  it("requires resynchronization after an input gap exceeds the timeout", () => {
    const { host, clock } = setup();
    startMatch(host);
    advanceTicks(host, clock, 180);
    host.acceptInput("host", makeInput(host, "host", 1));
    host.acceptInput("host", makeInput(host, "host", 3));
    clock.advance(251);
    expect(() => host.acceptInput("host", makeInput(host, "host", 4))).toThrow(
      expect.objectContaining({ code: "INPUT_SEQUENCE_GAP" })
    );
  });

  it("freezes simulation while paused and resumes through either member", () => {
    const { host, clock, events } = setup();
    startMatch(host);
    advanceTicks(host, clock, 180);
    host.requestPause("guest");
    const pausedTick = host.world?.serverTick;
    advanceTicks(host, clock, 120);
    expect(host.phase).toBe("paused");
    expect(host.world?.serverTick).toBe(pausedTick);
    host.requestPause("host");
    expect(host.phase).toBe("playing");
    advanceTicks(host, clock, 1);
    expect(host.world?.serverTick).toBe((pausedTick ?? 0) + 1);
    expectValidEvents(events);
  });

  it("reconnects with a new epoch, targeted full state, and neutral input", () => {
    const { host, clock, events } = setup();
    startMatch(host);
    advanceTicks(host, clock, 180);
    host.acceptInput("host", makeInput(host, "host", 1, { axis: 1 }));
    host.disconnect("host-socket");
    expect(host.phase).toBe("paused");

    clock.advance(RECONNECT_GRACE_MS - 1);
    const member = host.reconnect({
      roomCode: host.roomCode,
      displayName: "Host",
      preferredElement: "fire",
      reconnectToken: host.members.get("host")!.reconnectToken,
      socketId: "host-socket-2"
    });
    expect(member.connectionEpoch).toBe(1);
    expect(host.world?.snapshot.players[0]).toMatchObject({ ackInputSeq: 0, vx: 0 });
    expect(events).toContainEqual(
      expect.objectContaining({ event: "game:full-state", target: "host-socket-2" })
    );

    clock.advance(RECONNECT_COUNTDOWN_MS + 1);
    host.tick();
    expect(host.phase).toBe("playing");
    expect(events).toContainEqual(
      expect.objectContaining({
        event: "match:resumed",
        payload: expect.objectContaining({ resumedByPlayerId: "host" })
      })
    );
    expectValidEvents(events);
  });

  it("attributes automatic recovery resume to the reconnected non-host player", () => {
    const { host, clock, events } = setup();
    startMatch(host);
    advanceTicks(host, clock, 180);
    host.disconnect("guest-socket");
    host.reconnect({
      roomCode: host.roomCode,
      displayName: "Guest",
      preferredElement: "ice",
      reconnectToken: host.members.get("guest")!.reconnectToken,
      socketId: "guest-socket-2"
    });
    clock.advance(RECONNECT_COUNTDOWN_MS + 1);
    host.tick();
    expect(events).toContainEqual(
      expect.objectContaining({
        event: "match:resumed",
        payload: expect.objectContaining({ resumedByPlayerId: "guest" })
      })
    );
  });

  it.each(["playing", "paused"] as const)(
    "projects confirmations in member order and broadcasts only effective changes while %s",
    (phase) => {
      const { host, clock, events } = setup();
      startMatch(host);
      advanceTicks(host, clock, 180);
      if (phase === "paused") host.requestPause("host");
      events.length = 0;

      host.requestRestart("guest", true);
      expect(host.state().restartConfirmedPlayerIds).toEqual(["guest"]);
      expect(events.filter(({ event }) => event === "room:state")).toHaveLength(1);
      expect(events.at(-1)?.payload).toMatchObject({ restartConfirmedPlayerIds: ["guest"] });

      events.length = 0;
      host.requestRestart("guest", false);
      expect(host.state().restartConfirmedPlayerIds).toEqual([]);
      expect(events.at(-1)?.payload).toMatchObject({ restartConfirmedPlayerIds: [] });

      events.length = 0;
      host.requestRestart("guest", true);
      expect(events.filter(({ event }) => event === "room:state")).toHaveLength(1);
      events.length = 0;
      host.requestRestart("guest", true);
      expect(events).toEqual([]);
      host.requestRestart("host", false);
      expect(events).toEqual([]);

      host.requestRestart("host", true);
      expect(host.state().restartConfirmedPlayerIds).toEqual([]);
      expect(events.find(({ event }) => event === "room:state")?.payload).toMatchObject({
        restartConfirmedPlayerIds: ["host", "guest"]
      });
      expect(events.filter(({ event }) => event === "room:state").at(-1)?.payload).toMatchObject({
        restartConfirmedPlayerIds: []
      });
    }
  );

  it("cancels a pending restart and clears a disconnected member's confirmation", () => {
    const { host, clock, events } = setup();
    startMatch(host);
    advanceTicks(host, clock, 180);

    host.requestRestart("guest", true);
    host.requestRestart("host", true);
    expect(host.state().restartConfirmedPlayerIds).toEqual([]);

    advanceTicks(host, clock, 180);
    host.requestRestart("host", true);
    host.requestRestart("guest", true);
    expect(host.state().restartConfirmedPlayerIds).toEqual([]);

    advanceTicks(host, clock, 180);
    host.requestRestart("guest", true);
    events.length = 0;
    host.disconnect("guest-socket");
    expect(host.state().restartConfirmedPlayerIds).toEqual([]);
    expect(events.at(-1)).toMatchObject({
      event: "room:state",
      payload: { phase: "paused", restartConfirmedPlayerIds: [] }
    });
  });

  it("requires a connected room member and a restartable phase", () => {
    const { host, clock } = setup();
    expect(() => host.requestRestart("host", true)).toThrow(
      expect.objectContaining({ code: "INVALID_STATE" })
    );
    startMatch(host);
    expect(() => host.requestRestart("host", true)).toThrow(
      expect.objectContaining({ code: "INVALID_STATE" })
    );
    advanceTicks(host, clock, 180);
    expect(() => host.requestRestart("missing", true)).toThrow(
      expect.objectContaining({ code: "NOT_ROOM_MEMBER" })
    );
    host.disconnect("guest-socket");
    expect(() => host.requestRestart("guest", true)).toThrow(
      expect.objectContaining({ code: "NOT_ROOM_MEMBER" })
    );
    host.phase = "level-cleared";
    expect(() => host.requestRestart("host", true)).toThrow(
      expect.objectContaining({ code: "INVALID_STATE" })
    );
    host.phase = "aborted";
    expect(() => host.requestRestart("host", true)).toThrow(
      expect.objectContaining({ code: "INVALID_STATE" })
    );
    expect(host.state().restartConfirmedPlayerIds).toEqual([]);
  });

  it("starts a fresh run from completed only after both players confirm", () => {
    const { host, clock, events } = setup([makeRestartLevel()]);
    startMatch(host);
    completeLevel(host, clock);
    expect(host.phase).toBe("completed");
    const oldRunId = host.runId;
    const oldAttemptId = host.world?.snapshot.levelAttemptId;
    events.length = 0;

    host.requestRestart("guest", true);
    expect(host.phase).toBe("completed");
    expect(host.runId).toBe(oldRunId);
    expect(host.state().restartConfirmedPlayerIds).toEqual(["guest"]);
    expect(events.some(({ event }) => event === "match:started")).toBe(false);
    host.requestRestart("guest", true);
    host.requestRestart("host", true);

    expect(host.phase).toBe("countdown");
    expect(host.runId).not.toBe(oldRunId);
    expect(host.world?.snapshot.levelAttemptId).not.toBe(oldAttemptId);
    expect(host.world?.snapshot.levelId).toBe("forest-01");
    expect(host).toMatchObject({
      levelIndex: 0,
      totalDeaths: [0, 0],
      totalElapsedTicks: 0,
      totalCollectedGems: [0, 0]
    });
    expect(host.state().restartConfirmedPlayerIds).toEqual([]);
    expect(events.filter(({ event }) => event === "match:started")).toHaveLength(1);
    expectValidEvents(events);
  });

  it("rejects duplicate confirmation ids in the room state schema", () => {
    const { host } = setup();
    expect(() =>
      parseServerEvent("room:state", {
        ...host.state(),
        restartConfirmedPlayerIds: ["host", "host"]
      })
    ).toThrow();
  });

  it("restarts the current attempt only after both players confirm", () => {
    const { host, clock } = setup();
    startMatch(host);
    const firstAttempt = host.world?.snapshot.levelAttemptId;
    advanceTicks(host, clock, 180);
    host.requestRestart("host", true);
    expect(host.world?.snapshot.levelAttemptId).toBe(firstAttempt);
    host.requestRestart("host", false);
    host.requestRestart("guest", true);
    expect(host.world?.snapshot.levelAttemptId).toBe(firstAttempt);
    host.requestRestart("host", true);
    expect(host.world?.snapshot.levelAttemptId).not.toBe(firstAttempt);
    expect(host.phase).toBe("countdown");
    expect(host.world?.serverTick).toBe(0);
  });

  it("retains restart gameplay time without duplicating abandoned gems", () => {
    const { host, clock, events } = setup([makeRestartLevel()]);
    startMatch(host);
    advanceTicks(host, clock, 180);
    advanceTicks(host, clock, 10);
    expect(host.world?.elapsedTicks).toBe(10);
    expect(host.world?.snapshot.collectedGemIds).toEqual(["fire-gem-start", "ice-gem"]);

    host.requestPause("host");
    advanceTicks(host, clock, 120);
    expect(host.world?.elapsedTicks).toBe(10);
    host.requestRestart("host", true);
    host.requestRestart("guest", true);
    expect(host.phase).toBe("countdown");
    expect(host.world?.elapsedTicks).toBe(0);
    expect(host.world?.snapshot.collectedGemIds).toEqual([]);

    advanceTicks(host, clock, 180);
    host.acceptInput("host", makeInput(host, "host", 1, { axis: 1 }));
    host.acceptInput("guest", makeInput(host, "guest", 1, { axis: 1 }));
    for (let tick = 0; tick < 52; tick += 1) {
      clock.advance(TICK_MS);
      host.tick();
      if (tick === 40) host.acceptInput("guest", makeInput(host, "guest", 2));
    }
    host.acceptInput("host", makeInput(host, "host", 2));
    for (let tick = 0; tick < 100 && host.phase !== "completed"; tick += 1) {
      clock.advance(TICK_MS);
      host.tick();
    }

    expect(host.phase).toBe("completed");
    expect(host.world?.elapsedTicks).toBe(100);
    expect(events).toContainEqual(
      expect.objectContaining({
        event: "match:level-cleared",
        payload: expect.objectContaining({ elapsedTicks: 100, nextLevelId: null })
      })
    );
    expect(events).toContainEqual(
      expect.objectContaining({
        event: "match:completed",
        payload: expect.objectContaining({
          elapsedTicks: 110,
          totalDeaths: [0, 0],
          collectedGems: [2, 1]
        })
      })
    );
    expectValidEvents(events);
  });

  it("reports an empty room after the final reconnect grace expires", () => {
    const { host, clock } = setup();
    host.disconnect("host-socket");
    host.disconnect("guest-socket");
    clock.advance(RECONNECT_GRACE_MS);

    expect(host.tick()).toBe(false);
    expect(host.members.size).toBe(0);
    expect(host.world).toBeNull();
  });

  it("keeps the input sequence continuous across a level change", () => {
    // 回归：换关时服务端曾把 inputSeq 追踪器重置为 0，而客户端只在
    // connectionEpoch 变化时归零，换关后服务端等待一个永远不来的序号，
    // 之后所有输入被判为乱序而永久缓冲，玩家按任何键都不动。
    const { host, clock } = setup([makeRestartLevel("forest-01"), makeRestartLevel("ice-cave-01")]);
    startMatch(host);
    advanceTicks(host, clock, 180);
    expect(host.phase).toBe("playing");

    // 第一关：双方走到出口通关，客户端序号 1、2。
    host.acceptInput("host", makeInput(host, "host", 1, { axis: 1 }));
    host.acceptInput("guest", makeInput(host, "guest", 1, { axis: 1 }));
    for (let tick = 0; tick < 52; tick += 1) {
      clock.advance(TICK_MS);
      host.tick();
      if (tick === 40) host.acceptInput("guest", makeInput(host, "guest", 2));
    }
    host.acceptInput("host", makeInput(host, "host", 2));
    for (let tick = 0; tick < 100 && host.phase !== "level-cleared"; tick += 1) {
      clock.advance(TICK_MS);
      host.tick();
    }
    expect(host.phase).toBe("level-cleared");

    // 过渡期结束后进入第二关，客户端序号继续递增到 3。
    advanceTicks(host, clock, 120);
    expect(host.phase).toBe("countdown");
    expect(host.levelIndex).toBe(1);
    host.acceptInput("host", makeInput(host, "host", 3, { axis: 1 }));
    host.acceptInput("guest", makeInput(host, "guest", 3, { axis: 1 }));
    expect(host.world?.snapshot.players.map((player) => player.ackInputSeq)).toEqual([3, 3]);
    advanceTicks(host, clock, 190);
    expect(host.phase).toBe("playing");
    expect(host.world?.snapshot.players[0]?.vx).toBeCloseTo(220, 0);
  });

  it("retains deaths from abandoned attempts in the run total", () => {
    const { host, clock } = setup();
    startMatch(host);
    const level = host.world!.level.level;
    const fatalLevel = {
      ...level,
      hazards: [
        { id: "test-fatal-water", kind: "water" as const, x: 96, y: 620, width: 48, height: 36 }
      ]
    };
    host.world = new AuthoritativeWorld(
      host.roomId,
      { level: fatalLevel, hash: host.world!.level.hash },
      host.runId!,
      "fatal-attempt",
      [
        { playerId: "host", element: "fire", position: level.spawns.fire },
        { playerId: "guest", element: "ice", position: level.spawns.ice }
      ]
    );
    host.world.start(0);
    for (let tick = 0; tick < 181; tick += 1) {
      clock.advance(TICK_MS);
      host.world.tick();
    }
    expect(host.world.snapshot.players[0]?.deaths).toBe(1);

    host.phase = "playing";
    host.requestRestart("host", true);
    host.requestRestart("guest", true);
    expect(host).toMatchObject({ totalDeaths: [1, 0] });
    expect(host.world?.snapshot.players[0]?.deaths).toBe(0);
  });

  it("counts retained and final-attempt deaths exactly once on completion", () => {
    const level = makeRestartLevel();
    const { host, clock, events } = setup([level]);
    startMatch(host);
    const fatalLevel: Level = {
      ...level,
      hazards: [{ id: "fatal-water", kind: "water", x: 24, y: 608, width: 48, height: 32 }]
    };
    host.world = new AuthoritativeWorld(
      host.roomId,
      { level: fatalLevel, hash: host.world!.level.hash },
      host.runId!,
      "abandoned-attempt",
      [
        { playerId: "host", element: "fire", position: level.spawns.fire },
        { playerId: "guest", element: "ice", position: level.spawns.ice }
      ]
    );
    host.world.start(0);
    for (let tick = 0; tick < 181; tick += 1) {
      clock.advance(TICK_MS);
      host.world.tick();
    }
    expect(host.world.snapshot.players[0]?.deaths).toBe(1);

    host.phase = "playing";
    host.requestRestart("host", true);
    host.requestRestart("guest", true);
    expect(host).toMatchObject({ totalDeaths: [1, 0] });

    host.world = new AuthoritativeWorld(
      host.roomId,
      { level: fatalLevel, hash: host.world!.level.hash },
      host.runId!,
      "final-attempt",
      [
        { playerId: "host", element: "fire", position: level.spawns.fire },
        { playerId: "guest", element: "ice", position: level.spawns.ice }
      ]
    );
    host.world.start(0);
    host.phase = "playing";
    advanceTicks(host, clock, 180);
    host.acceptInput("host", makeInput(host, "host", 1, { axis: 1 }));
    host.acceptInput("guest", makeInput(host, "guest", 1, { axis: 1 }));
    for (let tick = 0; tick < 250; tick += 1) {
      clock.advance(TICK_MS);
      if (tick === 40) host.acceptInput("guest", makeInput(host, "guest", 2));
      if (tick === 111) host.acceptInput("host", makeInput(host, "host", 2));
      host.tick();
    }

    expect(host.phase).toBe("completed");
    expect(host.world?.snapshot.players[0]?.deaths).toBe(1);
    const finalElapsedTicks = host.world?.elapsedTicks;
    expect(events).toContainEqual(
      expect.objectContaining({
        event: "match:level-cleared",
        payload: expect.objectContaining({ elapsedTicks: finalElapsedTicks })
      })
    );
    expect(events).toContainEqual(
      expect.objectContaining({
        event: "match:completed",
        payload: expect.objectContaining({
          elapsedTicks: (finalElapsedTicks ?? 0) + 1,
          totalDeaths: [2, 0],
          collectedGems: [2, 1]
        })
      })
    );
    expectValidEvents(events);
  });

  it("aborts an active match when a player leaves", () => {
    const { host, clock, events } = setup();
    startMatch(host);
    advanceTicks(host, clock, 180);
    host.leave("guest");
    expect(host.phase).toBe("waiting");
    expect(host.world).toBeNull();
    expect(events).toContainEqual(
      expect.objectContaining({
        event: "match:aborted",
        payload: expect.objectContaining({ reason: "player-left" })
      })
    );
  });

  it("surfaces room failures as typed errors", () => {
    const { host } = setup();
    expect(() => host.acceptInput("missing", makeInput(host, "missing", 1))).toThrow(RoomError);
  });
});

describe("character selection", () => {
  it("assigns the element's default character when none is requested", () => {
    const { host } = setup();
    expect(host.state().players.map((player) => player.character)).toEqual([
      "fire-kenney",
      "ice-kenney"
    ]);
    expect(host.state().players.map((player) => player.element)).toEqual(["fire", "ice"]);
  });

  it("honours a requested character on create and join and derives the element from it", () => {
    const clock = new FakeClock();
    const emitter: RoomEmitter = { emit: () => undefined };
    const manager = new RoomManager(emitter, clock);
    const host = manager.create({
      playerId: "host",
      displayName: "Host",
      preferredElement: "fire",
      preferredCharacter: "fire-3d",
      socketId: "host-socket"
    });
    manager.join({
      roomCode: host.roomCode,
      playerId: "guest",
      displayName: "Guest",
      preferredElement: "ice",
      preferredCharacter: "ice-adventurer",
      socketId: "guest-socket"
    });

    expect(host.state().players.map((player) => player.character)).toEqual([
      "fire-3d",
      "ice-adventurer"
    ]);
    // 角色=元素：角色决定元素。
    expect(host.state().players.map((player) => player.element)).toEqual(["fire", "ice"]);
  });

  it("rejects a joining character whose element is already occupied", () => {
    const clock = new FakeClock();
    const emitter: RoomEmitter = { emit: () => undefined };
    const manager = new RoomManager(emitter, clock);
    const host = manager.create({
      playerId: "host",
      displayName: "Host",
      preferredElement: "fire",
      socketId: "host-socket"
    });
    expect(() =>
      manager.join({
        roomCode: host.roomCode,
        playerId: "guest",
        displayName: "Guest",
        preferredElement: "ice",
        preferredCharacter: "fire-female",
        socketId: "guest-socket"
      })
    ).toThrow(expect.objectContaining({ code: "ELEMENT_TAKEN" }));
  });

  it("switches character, follows the element, and clears both ready flags", () => {
    const { host } = setup();
    host.setReady("host", true);
    host.setReady("guest", true);
    expect(host.phase).toBe("ready");

    host.selectCharacter("host", "fire-3d");

    expect(host.state().players[0]).toMatchObject({ character: "fire-3d", element: "fire" });
    expect(host.state().players.map((player) => player.ready)).toEqual([false, false]);
    expect(host.phase).toBe("waiting");
  });

  it("switches the element when the new character belongs to the other element", () => {
    const clock = new FakeClock();
    const emitter: RoomEmitter = { emit: () => undefined };
    const manager = new RoomManager(emitter, clock);
    const host = manager.create({
      playerId: "host",
      displayName: "Host",
      preferredElement: "fire",
      socketId: "host-socket"
    });
    // 单人房间里元素不受对方占用，换成冰角色时元素随之变为 ice。
    host.selectCharacter("host", "ice-3d");
    expect(host.state().players[0]).toMatchObject({ character: "ice-3d", element: "ice" });
  });

  it("rejects a character whose element the opponent already holds", () => {
    const { host } = setup();
    // 对方是 ice-kenney，主机再选另一个冰角色 → 元素冲突。
    expect(() => host.selectCharacter("host", "ice-3d")).toThrow(
      expect.objectContaining({ code: "ELEMENT_TAKEN" })
    );
    // 对方是 fire-kenney，来宾选同元素的另一个角色 → 元素冲突。
    expect(() => host.selectCharacter("guest", "fire-female")).toThrow(
      expect.objectContaining({ code: "ELEMENT_TAKEN" })
    );
  });

  it("rejects the exact character the opponent already holds", () => {
    const { host } = setup();
    // 主机是 fire-kenney，来宾选完全相同的角色 → 角色冲突（先于元素冲突判定）。
    expect(() => host.selectCharacter("guest", "fire-kenney")).toThrow(
      expect.objectContaining({ code: "CHARACTER_TAKEN" })
    );
  });

  it("rejects character changes once the match has started", () => {
    const { host, clock } = setup();
    startMatch(host);
    expect(host.phase).toBe("countdown");
    expect(() => host.selectCharacter("host", "fire-3d")).toThrow(
      expect.objectContaining({ code: "INVALID_STATE" })
    );
    advanceTicks(host, clock, 180);
    expect(host.phase).toBe("playing");
    expect(() => host.selectCharacter("host", "fire-3d")).toThrow(
      expect.objectContaining({ code: "INVALID_STATE" })
    );
  });

  it("requires room membership to change a character", () => {
    const { host } = setup();
    expect(() => host.selectCharacter("missing", "fire-3d")).toThrow(
      expect.objectContaining({ code: "NOT_ROOM_MEMBER" })
    );
  });

  it("maps the legacy select-element event onto the element's default character", () => {
    const clock = new FakeClock();
    const emitter: RoomEmitter = { emit: () => undefined };
    const manager = new RoomManager(emitter, clock);
    const host = manager.create({
      playerId: "host",
      displayName: "Host",
      preferredElement: "fire",
      socketId: "host-socket"
    });
    host.selectElement("host", "ice");
    expect(host.state().players[0]).toMatchObject({ character: "ice-kenney", element: "ice" });
  });

  it("keeps the character unchanged across a reconnect", () => {
    const { host, clock } = setup();
    host.selectCharacter("host", "fire-3d");
    host.disconnect("host-socket");
    const member = host.reconnect({
      roomCode: host.roomCode,
      displayName: "Host",
      preferredElement: "fire",
      preferredCharacter: "fire-female",
      reconnectToken: host.members.get("host")!.reconnectToken,
      socketId: "host-socket-2"
    });
    expect(member.character).toBe("fire-3d");
    expect(member.element).toBe("fire");
    clock.advance(1);
  });
});
