import { describe, expect, it } from "vitest";
import {
  RECONNECT_GRACE_MS,
  RECONNECT_COUNTDOWN_MS,
  TICK_MS,
  LEVELS,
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

function setup() {
  const clock = new FakeClock();
  const events: EmittedEvent[] = [];
  const emitter: RoomEmitter = {
    emit(event, payload, target) {
      events.push({ event, payload, target });
    }
  };
  const manager = new RoomManager(emitter, clock);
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
    protocolVersion: 1,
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

  it("reports an empty room after the final reconnect grace expires", () => {
    const { host, clock } = setup();
    host.disconnect("host-socket");
    host.disconnect("guest-socket");
    clock.advance(RECONNECT_GRACE_MS);

    expect(host.tick()).toBe(false);
    expect(host.members.size).toBe(0);
    expect(host.world).toBeNull();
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
    const { host, clock, events } = setup();
    startMatch(host);
    const abandoned = host.world!.level.level;
    host.world = new AuthoritativeWorld(
      host.roomId,
      {
        level: {
          ...abandoned,
          hazards: [{ id: "fatal-water", kind: "water", x: 96, y: 620, width: 48, height: 36 }]
        },
        hash: host.world!.level.hash
      },
      host.runId!,
      "abandoned-attempt",
      [
        { playerId: "host", element: "fire", position: abandoned.spawns.fire },
        { playerId: "guest", element: "ice", position: abandoned.spawns.ice }
      ]
    );
    host.world.start(0);
    for (let tick = 0; tick < 181; tick += 1) {
      clock.advance(TICK_MS);
      host.world.tick();
    }
    expect(host.world.snapshot.players[0]?.deaths).toBe(1);

    host.phase = "playing";
    host.levelIndex = LEVELS.length - 1;
    host.requestRestart("host", true);
    host.requestRestart("guest", true);
    expect(host).toMatchObject({ totalDeaths: [1, 0] });

    const finalLevel: Level = {
      ...LEVELS[LEVELS.length - 1]!,
      worldWidth: 400,
      spawns: { fire: { x: 96, y: 600 }, ice: { x: 200, y: 600 } },
      platforms: [
        { id: "ground", x: 0, y: 640, width: 400, height: 32, oneWay: false, material: "ground" }
      ],
      hazards: [{ id: "fatal-water", kind: "water", x: 96, y: 608, width: 48, height: 32 }],
      gems: [
        { id: "fire-gem", element: "fire", x: 350, y: 600 },
        { id: "ice-gem", element: "ice", x: 350, y: 600 }
      ],
      checkpoints: [
        { id: "fire-checkpoint", element: "fire", x: 96, y: 600, width: 32, height: 40 }
      ],
      exits: [
        { id: "fire-exit", element: "fire", x: 200, y: 580, width: 48, height: 60 },
        { id: "ice-exit", element: "ice", x: 200, y: 580, width: 48, height: 60 }
      ],
      decorations: [],
      teachingHints: []
    };
    host.world = new AuthoritativeWorld(
      host.roomId,
      { level: finalLevel, hash: "aaaaaaaaaaaaaaaa" },
      host.runId!,
      "final-attempt",
      [
        { playerId: "host", element: "fire", position: finalLevel.spawns.fire },
        { playerId: "guest", element: "ice", position: finalLevel.spawns.ice }
      ]
    );
    host.world.start(0);
    host.phase = "playing";
    host.acceptInput("host", makeInput(host, "host", 1, { axis: 1 }));
    for (let tick = 0; tick < 400; tick += 1) {
      clock.advance(TICK_MS);
      if (tick === 270) host.acceptInput("host", makeInput(host, "host", 2));
      host.tick();
    }

    expect(host.phase).toBe("completed");
    expect(events).toContainEqual(
      expect.objectContaining({
        event: "match:completed",
        payload: expect.objectContaining({ totalDeaths: [2, 0] })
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
