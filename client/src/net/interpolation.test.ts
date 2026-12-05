import { describe, expect, it } from "vitest";
import { PROTOCOL_VERSION, type GameSnapshot } from "@forest-ice-fire/shared";
import { interpolateRemote } from "./interpolation";

function snapshot(tick: number, x: number): GameSnapshot {
  return {
    protocolVersion: PROTOCOL_VERSION,
    roomId: "r",
    runId: "run",
    levelAttemptId: "a",
    levelId: "forest-01",
    levelHash: "a".repeat(16),
    serverTick: tick,
    phase: "playing",
    countdownTicks: 0,
    players: [
      {
        playerId: "p2",
        x,
        y: 100,
        vx: 0,
        vy: 0,
        facing: 1,
        grounded: true,
        alive: true,
        deaths: 0,
        invulnerableTicks: 0,
        ackInputSeq: 0,
        connectionEpoch: 0
      },
      {
        playerId: "p1",
        x: 0,
        y: 100,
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
    pausedByPlayerId: null
  };
}

describe("remote interpolation", () => {
  it("interpolates only remote rendering state", () => {
    const before = snapshot(0, 0);
    const after = snapshot(3, 30);
    const result = interpolateRemote(before, after, 0.5, "p1");
    expect(result.players[0]?.x).toBe(15);
    expect(before.players[0]?.x).toBe(0);
  });

  it("keeps latest state when fewer than two snapshots exist", () => {
    expect(interpolateRemote(snapshot(0, 4), null, 0.5, "p1").players[0]?.x).toBe(4);
  });
});
