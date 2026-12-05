/**
 * Phase 6 exit criteria, part 2: a 1 second disconnect must recover full state within 3 seconds.
 *
 * The test drives the real `Room` reconnect path (`disconnect` -> `reconnect` -> grace timer)
 * on simulated time only:
 *
 *  1. start a match and play a few ticks so the world has non-trivial state;
 *  2. drop the socket and advance the clock ~1 s (well below `RECONNECT_GRACE_MS`);
 *  3. reconnect with the stored token and assert that a targeted `game:full-state` with
 *     reason `"reconnect"` arrives within 3 simulated seconds and is consistent with the world;
 *  4. assert the room resumes via `match:resumed`, the world keeps ticking, and no death is
 *     duplicated by the pause/reconnect cycle.
 */
import { describe, expect, it } from "vitest";
import {
  RECONNECT_COUNTDOWN_MS,
  RECONNECT_GRACE_MS,
  TICK_MS,
  type Element,
  type GameEvent,
  type GameFullState,
  type ServerEventPayloads
} from "@forest-ice-fire/shared";
import {
  advanceTicks,
  countDeaths,
  makeInput,
  setupRoom,
  startMatch,
  type EmittedEvent,
  type NetworkTestContext
} from "./harness.js";
import { makeCompletionLevel } from "./fixtures.js";

/** Play the match into `playing` with a bit of elapsed time and movement. */
function playFor(ticks: number): NetworkTestContext {
  const context = setupRoom([makeCompletionLevel()]);
  startMatch(context.room);
  advanceTicks(context.room, context.clock, 180 + ticks);
  expect(context.room.phase).toBe("playing");
  return context;
}

function resumedEvents(events: readonly EmittedEvent[]): ServerEventPayloads["match:resumed"][] {
  return events
    .filter((emitted) => emitted.event === "match:resumed")
    .map((emitted) => emitted.payload as ServerEventPayloads["match:resumed"]);
}

function deaths(events: readonly EmittedEvent[], playerId: string): number {
  return events.filter((emitted) => {
    if (emitted.event !== "game:event") return false;
    const event = emitted.payload as GameEvent;
    return event.kind === "player-died" && event.playerId === playerId;
  }).length;
}

interface MemberCase {
  playerId: string;
  displayName: string;
  element: Element;
  socketId: string;
}

const MEMBERS: readonly MemberCase[] = [
  { playerId: "host", displayName: "Host", element: "fire", socketId: "host-socket" },
  { playerId: "guest", displayName: "Guest", element: "ice", socketId: "guest-socket" }
];

describe("reconnect recovery", () => {
  for (const member of MEMBERS) {
    it(`recovers full state within 3 s after a 1 s ${member.playerId} disconnect`, () => {
      const context = playFor(30);
      const { room, clock, events } = context;
      const token = room.members.get(member.playerId)!.reconnectToken;

      // A few inputs so the world state is clearly non-trivial at the moment of disconnect.
      room.acceptInput(member.playerId, makeInput(room, member.playerId, 1, { axis: 1 }));
      advanceTicks(room, clock, 5);
      const beforeTick = room.world!.serverTick;
      const deathsBefore = deaths(events, "host") + deaths(events, "guest");

      room.disconnect(member.socketId);
      expect(room.phase).toBe("paused");
      expect(room.world!.phase).toBe("paused");
      const pausedTick = room.world!.serverTick;
      expect(pausedTick).toBe(beforeTick);

      // 1 second passes, still well inside the 15 s grace window; nothing simulates.
      advanceTicks(room, clock, 60);
      expect(room.phase).toBe("paused");
      expect(room.world!.serverTick).toBe(pausedTick);
      expect(pausedTick - beforeTick).toBe(0);

      events.length = 0;
      const reconnectAt = clock.now();
      const newSocketId = `${member.socketId}-recovered`;
      const reconnected = room.reconnect({
        roomCode: room.roomCode,
        displayName: member.displayName,
        preferredElement: member.element,
        reconnectToken: token,
        socketId: newSocketId
      });

      expect(reconnected.connectionState).toBe("connected");
      expect(reconnected.connectionEpoch).toBe(1);
      expect(reconnected.socketId).toBe(newSocketId);

      // 1) Targeted full state with reason "reconnect", within 3 simulated seconds.
      const reconnectStates = events.filter(
        (emitted) =>
          emitted.event === "game:full-state" &&
          (emitted.payload as GameFullState).reason === "reconnect"
      );
      expect(reconnectStates).toHaveLength(1);
      const fullStateEvent = reconnectStates[0]!;
      expect(fullStateEvent.target).toBe(newSocketId);
      const latencyMs = fullStateEvent.atMs - reconnectAt;
      expect(latencyMs).toBeGreaterThanOrEqual(0);
      expect(latencyMs).toBeLessThanOrEqual(RECONNECT_COUNTDOWN_MS);

      // 2) The payload is a consistent projection of the authoritative world.
      const state = fullStateEvent.payload as GameFullState;
      expect(state.phase).toBe("paused");
      expect(state.phase).toBe(room.world!.phase);
      expect(state.serverTick).toBe(room.world!.serverTick);
      expect(state.serverTick).toBe(pausedTick);
      expect(state.levelAttemptId).toBe(room.world!.snapshot.levelAttemptId);
      expect(state.levelId).toBe("complete-01");
      state.players.forEach((player, index) => {
        const authoritative = room.world!.snapshot.players[index]!;
        expect(player.playerId).toBe(authoritative.playerId);
        expect(player.x).toBe(authoritative.x);
        expect(player.y).toBe(authoritative.y);
        expect(player.connectionEpoch).toBe(room.orderedMembers[index]!.connectionEpoch);
      });
      // The reconnected player's transport-scoped input state was cleared. Velocity is not
      // transport-scoped: it is preserved and decays on the first resumed tick with no input.
      const reconnectedIndex = room.orderedMembers.findIndex(
        (candidate) => candidate.playerId === member.playerId
      );
      expect(state.players[reconnectedIndex]).toMatchObject({ ackInputSeq: 0 });
      expect(room.world!.snapshot.players[reconnectedIndex]!.ackInputSeq).toBe(0);

      // 3) The room resumes via the countdown timer and the world advances again.
      advanceTicks(room, clock, Math.ceil(RECONNECT_COUNTDOWN_MS / TICK_MS) + 1);
      expect(room.phase).toBe("playing");
      expect(room.world!.phase).toBe("playing");
      const resumed = resumedEvents(events);
      expect(resumed).toHaveLength(1);
      expect(resumed[0]!.resumedByPlayerId).toBe(member.playerId);
      expect(resumed[0]!.serverTick).toBe(pausedTick);

      advanceTicks(room, clock, 3);
      expect(room.world!.serverTick).toBeGreaterThan(pausedTick);

      // 4) The pause/reconnect cycle does not fabricate or duplicate deaths.
      expect(deaths(events, "host") + deaths(events, "guest")).toBe(0);
      expect(deathsBefore).toBe(0);
      expect(countDeaths(events, member.playerId)).toBe(0);
    });

    it(`accepts post-reconnect input on epoch 1 for the ${member.playerId}`, () => {
      const context = playFor(10);
      const { room, clock, events } = context;
      const memberInfo = MEMBERS.find((candidate) => candidate.playerId === member.playerId)!;

      room.disconnect(memberInfo.socketId);
      advanceTicks(room, clock, 60);
      room.reconnect({
        roomCode: room.roomCode,
        displayName: memberInfo.displayName,
        preferredElement: memberInfo.element,
        reconnectToken: room.members.get(member.playerId)!.reconnectToken,
        socketId: `${memberInfo.socketId}-recovered`
      });
      advanceTicks(room, clock, Math.ceil(RECONNECT_COUNTDOWN_MS / TICK_MS) + 1);
      expect(room.phase).toBe("playing");

      // Epoch 0 is now stale; the client must use epoch 1 with a fresh sequence.
      expect(() =>
        room.acceptInput(member.playerId, makeInput(room, member.playerId, 1, { axis: 1 }))
      ).toThrow(expect.objectContaining({ code: "STALE_EPOCH" }));

      room.acceptInput(
        member.playerId,
        makeInput(room, member.playerId, 1, { connectionEpoch: 1, axis: 1 })
      );
      const player = room.world!.snapshot.players.find(
        (candidate) => candidate.playerId === member.playerId
      )!;
      expect(player.ackInputSeq).toBe(1);
      // The world snapshot always reports epoch 0; the room projects the real epoch onto
      // outbound snapshots, and the member is the authoritative record of it.
      expect(room.members.get(member.playerId)!.connectionEpoch).toBe(1);
      const lastSnapshot = [...events]
        .reverse()
        .find((emitted) => emitted.event === "game:snapshot");
      const projected = (
        lastSnapshot?.payload as { players: { playerId: string; connectionEpoch: number }[] }
      ).players.find((candidate) => candidate.playerId === member.playerId)!;
      expect(projected.connectionEpoch).toBe(1);

      advanceTicks(room, clock, 1);
      const moved = room.world!.snapshot.players.find(
        (candidate) => candidate.playerId === member.playerId
      )!;
      expect(moved.vx).toBeCloseTo(220, 0);
    });
  }

  it("resumes exactly once even if extra ticks run after the resume", () => {
    const context = playFor(10);
    const { room, clock, events } = context;
    room.disconnect("host-socket");
    advanceTicks(room, clock, 60);
    room.reconnect({
      roomCode: room.roomCode,
      displayName: "Host",
      preferredElement: "fire",
      reconnectToken: context.hostToken,
      socketId: "host-socket-recovered"
    });
    advanceTicks(room, clock, Math.ceil(RECONNECT_COUNTDOWN_MS / TICK_MS) + 1);
    advanceTicks(room, clock, 120);
    expect(resumedEvents(events)).toHaveLength(1);
  });

  it("keeps the game paused until the reconnect countdown elapses", () => {
    const context = playFor(10);
    const { room, clock } = context;
    room.disconnect("guest-socket");
    advanceTicks(room, clock, 60);
    room.reconnect({
      roomCode: room.roomCode,
      displayName: "Guest",
      preferredElement: "ice",
      reconnectToken: context.guestToken,
      socketId: "guest-socket-recovered"
    });
    const pausedTick = room.world!.serverTick;

    advanceTicks(room, clock, Math.ceil(RECONNECT_COUNTDOWN_MS / TICK_MS) - 2);
    expect(room.phase).toBe("paused");
    expect(room.world!.serverTick).toBe(pausedTick);

    advanceTicks(room, clock, 3);
    expect(room.phase).toBe("playing");
    expect(room.world!.serverTick).toBeGreaterThan(pausedTick);
  });

  it("still accepts a reconnect one second into the 15 s grace window", () => {
    const context = playFor(10);
    const { room, clock } = context;
    room.disconnect("host-socket");
    advanceTicks(room, clock, 60);
    expect(room.phase).toBe("paused");
    expect(room.members.has("host")).toBe(true);

    // The reconnect succeeds because 1 s < RECONNECT_GRACE_MS (15 s).
    expect(RECONNECT_GRACE_MS).toBeGreaterThan(1_000);
    const member = room.reconnect({
      roomCode: room.roomCode,
      displayName: "Host",
      preferredElement: "fire",
      reconnectToken: context.hostToken,
      socketId: "host-socket-recovered"
    });
    expect(member.connectionState).toBe("connected");
  });
});
