import { describe, expect, it } from "vitest";
import {
  PROTOCOL_VERSION,
  SNAPSHOT_EXPIRY_MS,
  SNAPSHOT_INTERVAL_TICKS,
  type GameSnapshot
} from "@forest-ice-fire/shared";
import { SnapshotBuffer } from "./snapshot-buffer";

function snapshot(serverTick: number, runId = "run"): GameSnapshot {
  return {
    protocolVersion: PROTOCOL_VERSION,
    roomId: "room",
    runId,
    levelAttemptId: "attempt",
    levelId: "forest-01",
    levelHash: "a".repeat(16),
    serverTick,
    phase: "playing",
    countdownTicks: 0,
    players: [],
    collectedGemIds: [],
    activatedCheckpointIds: [],
    exitHoldTicks: [0, 0],
    lastEventSeq: 0,
    pausedByPlayerId: null
  } as GameSnapshot;
}

describe("snapshot buffer", () => {
  it("sorts, ignores duplicates and rejects gaps", () => {
    const buffer = new SnapshotBuffer();
    expect(buffer.push(snapshot(6))).toBe("ready");
    expect(buffer.push(snapshot(3))).toBe("ready");
    expect(buffer.push(snapshot(3))).toBe("ready");
    expect(buffer.push(snapshot(15))).toBe("input-gap");
    expect(buffer.push(snapshot(12, "next"))).toBe("ready");
  });

  it("finds an interpolation pair and expires stale snapshots", () => {
    const buffer = new SnapshotBuffer();
    buffer.push(snapshot(0));
    buffer.push(snapshot(SNAPSHOT_INTERVAL_TICKS));
    expect(buffer.getInterpolationPair(SNAPSHOT_INTERVAL_TICKS * 100)).toMatchObject({
      before: { serverTick: 0 },
      after: { serverTick: SNAPSHOT_INTERVAL_TICKS }
    });
    expect(buffer.getInterpolationPair(999_999)).toBeNull();
    expect(buffer.needsResync(999_999)).toBe("expired-snapshot");
    expect(buffer.needsResync(0)).toBeNull();
    expect(SNAPSHOT_EXPIRY_MS).toBe(500);
  });
});
