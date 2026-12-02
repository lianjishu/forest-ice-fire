import { describe, expect, it } from "vitest";
import {
  PROTOCOL_VERSION,
  TICK_MS,
  parseServerEvent,
  type Level,
  type PlayerInput,
  type ServerEventName,
  type ServerEventPayloads
} from "@forest-ice-fire/shared";
import { RoomManager, type Room, type RoomEmitter } from "../../server/src/rooms/room.js";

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

function makeLevel(id: string, theme: Level["theme"]): Level {
  return {
    id,
    theme,
    version: 1,
    worldWidth: 200,
    worldHeight: 120,
    spawns: { fire: { x: 40, y: 70 }, ice: { x: 60, y: 70 } },
    platforms: [
      { id: "ground", x: 0, y: 100, width: 200, height: 20, oneWay: false, material: "ground" }
    ],
    hazards: [],
    gems: [
      { id: `${id}-fire-gem`, element: "fire", x: 40, y: 84 },
      { id: `${id}-ice-gem`, element: "ice", x: 60, y: 84 }
    ],
    checkpoints: [],
    exits: [
      { id: `${id}-fire-exit`, element: "fire", x: 30, y: 60, width: 80, height: 40 },
      { id: `${id}-ice-exit`, element: "ice", x: 30, y: 60, width: 80, height: 40 }
    ],
    decorations: [],
    teachingHints: [],
    suggestedPacing: "tutorial"
  };
}

function eventPayloads<K extends ServerEventName>(
  events: EmittedEvent[],
  event: K
): ServerEventPayloads[K][] {
  return events
    .filter((emitted) => emitted.event === event)
    .map((emitted) => emitted.payload as ServerEventPayloads[K]);
}

function advanceTicks(room: Room, clock: FakeClock, ticks: number): void {
  for (let tick = 0; tick < ticks; tick += 1) {
    clock.advance(TICK_MS);
    room.tick();
  }
}

function makeInput(room: Room, playerId: string, inputSeq: number): PlayerInput {
  return {
    protocolVersion: PROTOCOL_VERSION,
    roomId: room.roomId,
    playerId,
    connectionEpoch: 0,
    inputSeq,
    axis: 0,
    jumpHeld: false,
    jumpPressId: 0
  };
}

function expectInputStateCleared(room: Room, lastAppliedSequence: number): void {
  for (const member of room.orderedMembers) {
    // inputSeq 在 connectionEpoch 内单调递增：换关只清空待处理缓冲，
    // 不回退已应用序号，否则客户端后续输入会被判为乱序而永久缓冲。
    expect(member.sequence.lastAppliedSequence).toBe(lastAppliedSequence);
    expect(member.sequence.bufferedCount).toBe(0);
    expect(member.pendingInputs.size).toBe(0);
    expect(member.latestInput).toBeNull();
  }
  // 新世界的 ack 延续客户端已确认的序号，不归零。
  expect(room.world?.snapshot.players.map((player) => player.ackInputSeq)).toEqual([
    lastAppliedSequence,
    lastAppliedSequence
  ]);
}

/** 换关后客户端序号继续递增，服务端必须按新序号继续接受输入。 */
function expectInputAccepted(room: Room, hostSeq: number, guestSeq: number): void {
  room.acceptInput("host", makeInput(room, "host", hostSeq));
  room.acceptInput("guest", makeInput(room, "guest", guestSeq));
  expect(room.world?.snapshot.players.map((player) => player.ackInputSeq)).toEqual([
    hostSeq,
    guestSeq
  ]);
}
describe("level progression", () => {
  it("runs forest, ice, and fire in order with two-second transitions and aggregate stats", () => {
    const clock = new FakeClock();
    const events: EmittedEvent[] = [];
    const emitter: RoomEmitter = {
      emit(event, payload, target) {
        events.push({ event, payload, target });
      }
    };
    const levels = [
      makeLevel("forest-01", "forest"),
      makeLevel("ice-cave-01", "ice-cave"),
      makeLevel("fire-01", "fire")
    ];
    const manager = new RoomManager(emitter, clock, levels);
    const host = manager.create({
      playerId: "host",
      displayName: "Host",
      preferredElement: "fire",
      socketId: "host-socket"
    });
    manager.join({
      roomCode: host.roomCode,
      playerId: "guest",
      displayName: "Guest",
      preferredElement: "ice",
      socketId: "guest-socket"
    });
    host.setReady("host", true);
    host.setReady("guest", true);
    host.startMatch();

    const runId = host.runId;
    const forestAttemptId = host.world?.snapshot.levelAttemptId;
    expect(host.phase).toBe("countdown");
    expectInputStateCleared(host, 0);
    expectInputAccepted(host, 1, 1);
    advanceTicks(host, clock, 180 + 60);

    expect(host.phase).toBe("level-cleared");
    expect(host.levelIndex).toBe(0);
    let cleared = eventPayloads(events, "match:level-cleared");
    expect(cleared).toHaveLength(1);
    expect(cleared[0]).toMatchObject({
      runId,
      levelAttemptId: forestAttemptId,
      levelId: "forest-01",
      elapsedTicks: 60,
      nextLevelId: "ice-cave-01"
    });

    advanceTicks(host, clock, 119);
    expect(host.phase).toBe("level-cleared");
    expect(eventPayloads(events, "match:started")).toHaveLength(1);
    advanceTicks(host, clock, 1);

    expect(host.phase).toBe("countdown");
    expect(host.levelIndex).toBe(1);
    const iceAttemptId = host.world?.snapshot.levelAttemptId;
    expect(iceAttemptId).not.toBe(forestAttemptId);
    expectInputStateCleared(host, 1);
    expectInputAccepted(host, 2, 2);
    let started = eventPayloads(events, "match:started");
    expect(started[1]).toMatchObject({
      runId,
      levelAttemptId: iceAttemptId,
      levelId: "ice-cave-01",
      countdownTicks: 180
    });
    advanceTicks(host, clock, 180 + 60);

    expect(host.phase).toBe("level-cleared");
    expect(host.levelIndex).toBe(1);
    cleared = eventPayloads(events, "match:level-cleared");
    expect(cleared).toHaveLength(2);
    expect(cleared[1]).toMatchObject({
      runId,
      levelAttemptId: iceAttemptId,
      levelId: "ice-cave-01",
      elapsedTicks: 60,
      nextLevelId: "fire-01"
    });

    advanceTicks(host, clock, 119);
    expect(host.phase).toBe("level-cleared");
    expect(eventPayloads(events, "match:started")).toHaveLength(2);
    advanceTicks(host, clock, 1);

    expect(host.phase).toBe("countdown");
    expect(host.levelIndex).toBe(2);
    const fireAttemptId = host.world?.snapshot.levelAttemptId;
    expect(fireAttemptId).not.toBe(iceAttemptId);
    expectInputStateCleared(host, 2);
    expectInputAccepted(host, 3, 3);
    started = eventPayloads(events, "match:started");
    expect(started[2]).toMatchObject({
      runId,
      levelAttemptId: fireAttemptId,
      levelId: "fire-01",
      countdownTicks: 180
    });
    advanceTicks(host, clock, 180 + 60);

    expect(host.phase).toBe("completed");
    expect(host.levelIndex).toBe(2);
    expect(host.world?.snapshot.levelId).toBe("fire-01");
    cleared = eventPayloads(events, "match:level-cleared");
    expect(cleared).toHaveLength(3);
    expect(cleared[2]).toMatchObject({
      runId,
      levelAttemptId: fireAttemptId,
      levelId: "fire-01",
      elapsedTicks: 60,
      nextLevelId: null
    });
    const completed = eventPayloads(events, "match:completed");
    expect(completed).toHaveLength(1);
    expect(completed[0]).toEqual({
      protocolVersion: PROTOCOL_VERSION,
      roomId: host.roomId,
      runId,
      elapsedTicks: 180,
      totalDeaths: [0, 0],
      collectedGems: [3, 3]
    });
    expect(events.findIndex((emitted) => emitted.event === "match:completed")).toBeGreaterThan(
      events.findIndex(
        (emitted) =>
          emitted.event === "match:level-cleared" &&
          (emitted.payload as ServerEventPayloads["match:level-cleared"]).nextLevelId === null
      )
    );
    expect(started.map((event) => event.levelId)).toEqual(["forest-01", "ice-cave-01", "fire-01"]);

    const eventCount = events.length;
    advanceTicks(host, clock, 240);
    expect(host.phase).toBe("completed");
    expect(host.levelIndex).toBe(2);
    expect(host.world?.snapshot.levelAttemptId).toBe(fireAttemptId);
    expect(eventPayloads(events, "match:started")).toHaveLength(3);
    expect(eventPayloads(events, "match:level-cleared")).toHaveLength(3);
    expect(eventPayloads(events, "match:completed")).toHaveLength(1);
    expect(events).toHaveLength(eventCount);

    for (const emitted of events) {
      expect(parseServerEvent(emitted.event, emitted.payload)).toEqual(emitted.payload);
    }
  });
});
