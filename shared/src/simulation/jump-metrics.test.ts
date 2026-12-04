import { describe, expect, it } from "vitest";
import { DEFAULT_CHARACTER_TUNING, type CharacterTuning } from "../tuning/character.js";
import {
  createCharacterState,
  stepCharacter,
  type CharacterInput,
  type CharacterState
} from "./character.js";
import { fromFixedPoint, pixelsToFixedVelocity, toFixedPoint } from "./fixed-point.js";
import { measureJumpMetrics, type JumpMetrics } from "./jump-metrics.js";

const MAX_EXPECTED_AIRTIME_TICKS = 600;

function measureWithHoldDuration(
  heldTicks: number,
  tuning: CharacterTuning = DEFAULT_CHARACTER_TUNING
): JumpMetrics {
  const bodyHeightPx = fromFixedPoint(tuning.bodyHeight);
  const ground = {
    kind: "solid" as const,
    bounds: {
      x: 0,
      y: toFixedPoint(bodyHeightPx),
      width: toFixedPoint(1_000_000),
      height: toFixedPoint(1)
    }
  };
  let state: CharacterState = {
    ...createCharacterState({ x: 0, y: 0 }),
    grounded: true,
    coyoteTicksRemaining: tuning.coyoteTicks
  };
  const startX = state.position.x;
  const startY = state.position.y;
  let apex = startY;
  let airtimeTicks = 0;

  for (let tick = 0; tick < MAX_EXPECTED_AIRTIME_TICKS; tick += 1) {
    const input: CharacterInput = {
      horizontal: 1,
      jumpPressed: tick === 0,
      jumpHeld: tick < heldTicks
    };
    state = stepCharacter(state, input, [ground], tuning);
    if (tick > 0) {
      apex = Math.min(apex, state.position.y);
      if (state.grounded) {
        airtimeTicks = tick;
        break;
      }
    }
  }

  return {
    apexPx: fromFixedPoint(startY - apex),
    horizontalReachPx: fromFixedPoint(state.position.x - startX),
    airtimeTicks
  };
}

describe("measureJumpMetrics", () => {
  it("measures a positive held jump that lands within the tick budget", () => {
    const metrics = measureJumpMetrics();

    expect(metrics.apexPx).toBeGreaterThan(0);
    expect(metrics.horizontalReachPx).toBeGreaterThan(0);
    expect(metrics.airtimeTicks).toBeGreaterThan(0);
    expect(metrics.airtimeTicks).toBeLessThanOrEqual(MAX_EXPECTED_AIRTIME_TICKS);
  });

  it("measures a tapped jump as shorter than a held jump", () => {
    const held = measureJumpMetrics();
    const tapped = measureWithHoldDuration(1);

    expect(tapped.apexPx).toBeLessThan(held.apexPx);
    expect(tapped.horizontalReachPx).toBeLessThan(held.horizontalReachPx);
    expect(tapped.airtimeTicks).toBeLessThan(held.airtimeTicks);
  });

  it("increases measured reach when jump speed increases", () => {
    // Compare against a speed *above* the current default, so raising the default tuning does not
    // silently turn this into a "stronger is weaker" assertion.
    const baseline = measureJumpMetrics();
    const stronger = measureJumpMetrics({
      ...DEFAULT_CHARACTER_TUNING,
      jumpSpeedPerTick: pixelsToFixedVelocity(800)
    });

    expect(stronger.apexPx).toBeGreaterThan(baseline.apexPx);
    expect(stronger.horizontalReachPx).toBeGreaterThan(baseline.horizontalReachPx);
    expect(stronger.airtimeTicks).toBeGreaterThan(baseline.airtimeTicks);
  });

  it("is deterministic for identical tuning and input", () => {
    expect(measureJumpMetrics()).toEqual(measureJumpMetrics());
  });

  it("throws instead of looping forever when a jump cannot land in the tick budget", () => {
    expect(() =>
      measureJumpMetrics({
        ...DEFAULT_CHARACTER_TUNING,
        jumpSpeedPerTick: pixelsToFixedVelocity(10_000),
        riseGravityPerTick: 1
      })
    ).toThrow(/tick budget/i);
  });
});
