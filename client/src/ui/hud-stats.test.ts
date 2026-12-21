import { describe, expect, it } from "vitest";
import {
  PROTOCOL_VERSION,
  getLevel,
  type GameSnapshot,
  type RoomState
} from "@forest-ice-fire/shared";
import { deriveHudPlayerStats } from "./hud-stats";

function room(): RoomState {
  return {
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
        displayName: "Host",
        element: "fire",
        character: "fire-kenney",
        ready: true,
        connectionState: "connected",
        connectionEpoch: 1
      },
      {
        playerId: "p2",
        displayName: "Guest",
        element: "ice",
        character: "ice-kenney",
        ready: true,
        connectionState: "connected",
        connectionEpoch: 1
      }
    ],
    restartConfirmedPlayerIds: [],
    reconnectCountdownMs: null
  };
}

function snapshot(collectedGemIds: string[], deaths: [number, number] = [2, 5]): GameSnapshot {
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
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        facing: 1,
        grounded: true,
        alive: true,
        deaths: deaths[0],
        invulnerableTicks: 0,
        ackInputSeq: 0,
        connectionEpoch: 1
      },
      {
        playerId: "p2",
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        facing: 1,
        grounded: true,
        alive: true,
        deaths: deaths[1],
        invulnerableTicks: 0,
        ackInputSeq: 0,
        connectionEpoch: 1
      }
    ],
    collectedGemIds,
    activatedCheckpointIds: [],
    exitHoldTicks: [0, 0],
    lastEventSeq: 0,
    pausedByPlayerId: null
  };
}

describe("HUD player stats", () => {
  it("derives separate element totals and death counts from authoritative state", () => {
    const stats = deriveHudPlayerStats(room(), snapshot(["forest-fire-gem-1"]));
    expect(stats).toEqual([
      { playerId: "p1", displayName: "Host", element: "fire", collected: 1, total: 3, deaths: 2 },
      { playerId: "p2", displayName: "Guest", element: "ice", collected: 0, total: 3, deaths: 5 }
    ]);
  });

  it("filters by exact gem element rather than ID substrings", () => {
    const level = getLevel("forest-01").level;
    const fireGem = level.gems.find((gem) => gem.element === "fire")!;
    const iceGem = level.gems.find((gem) => gem.element === "ice")!;
    const misleadingIds = [
      fireGem.id,
      iceGem.id,
      `ice-fire-gem-1:${fireGem.id}`,
      `fire-ice-gem-2:${iceGem.id}`,
      `${fireGem.id}-extra`,
      "unknown-gem"
    ];
    const stats = deriveHudPlayerStats(room(), snapshot(misleadingIds));
    expect(stats.map(({ collected }) => collected)).toEqual([1, 1]);
  });

  it.each([
    { ids: [], expected: [0, 0] },
    {
      ids: getLevel("forest-01").level.gems.map((gem) => gem.id),
      expected: [3, 3]
    },
    {
      ids: getLevel("forest-01")
        .level.gems.filter((gem) => gem.element === "ice")
        .map((gem) => gem.id),
      expected: [0, 3]
    }
  ])("handles zero, partial, and complete collection: $expected", ({ ids, expected }) => {
    const stats = deriveHudPlayerStats(room(), snapshot(ids));
    expect(stats.map(({ collected }) => collected)).toEqual(expected);
    expect(stats.map(({ total }) => total)).toEqual([3, 3]);
  });

  it("returns no rows until both room and snapshot are available", () => {
    expect(deriveHudPlayerStats(null, snapshot([]))).toEqual([]);
    expect(deriveHudPlayerStats(room(), null)).toEqual([]);
  });
});
