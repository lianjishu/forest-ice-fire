import { DEFAULT_CHARACTER_TUNING, type CharacterTuning } from "../tuning/character.js";
import { createCharacterState, stepCharacter, type CharacterState } from "./character.js";
import { fromFixedPoint, toFixedPoint } from "./fixed-point.js";

export interface JumpMetrics {
  apexPx: number;
  horizontalReachPx: number;
  airtimeTicks: number;
}

/** Ten seconds at the authoritative 60 Hz tick rate. */
export const JUMP_MEASUREMENT_MAX_TICKS = 600;

/**
 * Measure a full held jump through the authoritative character and collider simulation.
 * Horizontal input is held right so the result also describes same-height landing reach.
 */
export function measureJumpMetrics(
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
  let highestY = startY;
  let leftGround = false;

  for (let tick = 0; tick < JUMP_MEASUREMENT_MAX_TICKS; tick += 1) {
    state = stepCharacter(
      state,
      {
        horizontal: 1,
        jumpPressed: tick === 0,
        jumpHeld: true
      },
      [ground],
      tuning
    );
    highestY = Math.min(highestY, state.position.y);
    if (!state.grounded) {
      leftGround = true;
    } else if (leftGround) {
      return {
        apexPx: fromFixedPoint(startY - highestY),
        horizontalReachPx: fromFixedPoint(state.position.x - startX),
        airtimeTicks: tick
      };
    }
  }

  throw new Error(`Jump measurement exceeded ${JUMP_MEASUREMENT_MAX_TICKS} tick budget`);
}
