import { describe, expect, it } from "vitest";
import {
  CHARACTER_BODY_HEIGHT,
  CHARACTER_BODY_WIDTH,
  StaticColliderGrid,
  createFixedRect,
  fromFixedPoint,
  toFixedPoint,
  type SnapshotPlayer
} from "@forest-ice-fire/shared";
import { PredictionController } from "./prediction";

const colliders = new StaticColliderGrid([
  {
    kind: "solid",
    bounds: createFixedRect(toFixedPoint(0), toFixedPoint(600), toFixedPoint(500), toFixedPoint(20))
  }
]);

function player(overrides: Partial<SnapshotPlayer> = {}): SnapshotPlayer {
  return {
    playerId: "p1",
    x: 100,
    y: 570,
    vx: 0,
    vy: 0,
    facing: 1,
    grounded: true,
    alive: true,
    deaths: 0,
    invulnerableTicks: 0,
    ackInputSeq: 0,
    connectionEpoch: 0,
    ...overrides
  };
}

describe("prediction", () => {
  it("steps with shared fixed-point physics and acknowledges history", () => {
    const prediction = new PredictionController();
    prediction.reset(player(), colliders);
    prediction.queue({ axis: 1, jumpHeld: false, jumpPressed: false }, 1);
    const state = prediction.step();
    expect(fromFixedPoint(state.position.x)).toBeGreaterThan(100);
    expect(state.grounded).toBe(true);
    prediction.acknowledge(1, player({ x: fromFixedPoint(state.position.x), ackInputSeq: 1 }));
    expect(prediction.pendingInputSeqs).toEqual([]);
  });

  it("resynchronizes authoritative state without dropping unacknowledged inputs", () => {
    const prediction = new PredictionController();
    prediction.reset(player(), colliders);
    prediction.queue({ axis: 1, jumpHeld: false, jumpPressed: false }, 1);
    prediction.queue({ axis: 1, jumpHeld: false, jumpPressed: false }, 2);
    prediction.resynchronize(player({ x: 101, ackInputSeq: 0 }), colliders);
    expect(prediction.pendingInputSeqs).toEqual([1, 2]);
    expect(fromFixedPoint(prediction.hiddenState.position.x)).toBeGreaterThan(101);
  });

  it("detects missing unacknowledged inputs and rebuilds hidden fields", () => {
    const prediction = new PredictionController();
    prediction.reset(player(), colliders);
    prediction.queue({ axis: 1, jumpHeld: false, jumpPressed: false }, 1);
    prediction.queue({ axis: 1, jumpHeld: false, jumpPressed: false }, 3);
    prediction.acknowledge(1, player());
    expect(prediction.needsHardCorrection).toBe(true);
    expect(prediction.hiddenState).toMatchObject({ jumpBufferTicksRemaining: 0 });
    expect(CHARACTER_BODY_WIDTH).toBeGreaterThan(0);
    expect(CHARACTER_BODY_HEIGHT).toBeGreaterThan(0);
  });
});
