import { describe, expect, it } from "vitest";
import { FIXED_POINT_SCALE, toFixedPoint, type SnapshotPlayer } from "@forest-ice-fire/shared";
import type { PredictionFrame } from "./prediction";
import { CorrectionController } from "./correction";

function predicted(x: number): PredictionFrame {
  return {
    inputSeq: 1,
    action: { axis: 1, jumpHeld: false, jumpPressed: false },
    state: {
      position: { x: toFixedPoint(x), y: toFixedPoint(100) },
      velocity: { x: 0, y: 0 },
      grounded: true,
      coyoteTicksRemaining: 0,
      jumpBufferTicksRemaining: 0,
      jumpCutApplied: false
    }
  };
}

function authoritative(x: number, ackInputSeq = 1): SnapshotPlayer {
  return {
    playerId: "p1",
    x,
    y: 100,
    vx: 0,
    vy: 0,
    facing: 1,
    grounded: true,
    alive: true,
    deaths: 0,
    invulnerableTicks: 0,
    ackInputSeq,
    connectionEpoch: 0
  };
}

describe("correction", () => {
  it("smooths small errors without changing logical state", () => {
    const correction = new CorrectionController();
    const result = correction.apply(authoritative(100), predicted(105));
    expect(result.kind).toBe("soft");
    expect(result.durationMs).toBe(80);
    expect(correction.logicalPosition).toEqual({ x: toFixedPoint(105), y: toFixedPoint(100) });
  });

  it("hard aligns large errors and forced resets", () => {
    const correction = new CorrectionController();
    expect(correction.apply(authoritative(100), predicted(150)).kind).toBe("hard");
    expect(correction.logicalPosition).toEqual({ x: toFixedPoint(100), y: toFixedPoint(100) });
    expect(correction.apply(authoritative(100), predicted(101), true).kind).toBe("hard");
    expect(FIXED_POINT_SCALE).toBe(256);
  });
});
