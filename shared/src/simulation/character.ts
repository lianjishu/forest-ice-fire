import { DEFAULT_CHARACTER_TUNING, type CharacterTuning } from "../tuning/character.js";
import {
  assertFixedCoordinate,
  assertFixedVector,
  assertFixedVelocity,
  assertSafeInteger,
  multiplyFixedByRatio,
  type FixedVector
} from "./fixed-point.js";
import { moveAndCollide, type ColliderSource } from "./collision.js";

export interface CharacterInput {
  readonly horizontal: -1 | 0 | 1;
  /** True only on the tick the jump button transitions from released to pressed. */
  readonly jumpPressed: boolean;
  readonly jumpHeld: boolean;
}

export interface CharacterState {
  /** Top-left position in fixed-point subunits. */
  readonly position: FixedVector;
  /** Velocity in fixed-point subunits per tick. */
  readonly velocity: FixedVector;
  readonly grounded: boolean;
  /** Includes the current tick; zero means coyote jumping is unavailable. */
  readonly coyoteTicksRemaining: number;
  /** Includes the current tick; zero means no buffered jump remains. */
  readonly jumpBufferTicksRemaining: number;
  /** Prevents applying the released-jump multiplier more than once per jump. */
  readonly jumpCutApplied: boolean;
}

export function createCharacterState(position: FixedVector): CharacterState {
  assertFixedVector(position, "position");
  return {
    position: { x: position.x, y: position.y },
    velocity: { x: 0, y: 0 },
    grounded: false,
    coyoteTicksRemaining: 0,
    jumpBufferTicksRemaining: 0,
    jumpCutApplied: false
  };
}

function assertNonNegativeInteger(value: number, name: string): void {
  assertSafeInteger(value, name);
  if (value < 0) {
    throw new RangeError(`${name} must be non-negative`);
  }
}

function assertTuning(tuning: CharacterTuning): void {
  for (const [name, value] of [
    ["bodyWidth", tuning.bodyWidth],
    ["bodyHeight", tuning.bodyHeight],
    ["moveSpeedPerTick", tuning.moveSpeedPerTick],
    ["jumpSpeedPerTick", tuning.jumpSpeedPerTick],
    ["riseGravityPerTick", tuning.riseGravityPerTick],
    ["fallGravityPerTick", tuning.fallGravityPerTick],
    ["maxFallSpeedPerTick", tuning.maxFallSpeedPerTick]
  ] as const) {
    assertSafeInteger(value, name);
    if (value <= 0) {
      throw new RangeError(`${name} must be positive`);
    }
  }
  assertNonNegativeInteger(tuning.coyoteTicks, "coyoteTicks");
  assertNonNegativeInteger(tuning.jumpBufferTicks, "jumpBufferTicks");
  assertSafeInteger(tuning.jumpCutNumerator, "jumpCutNumerator");
  assertSafeInteger(tuning.jumpCutDenominator, "jumpCutDenominator");
  if (tuning.jumpCutNumerator < 0 || tuning.jumpCutDenominator <= 0) {
    throw new RangeError("jump cut ratio must be non-negative with a positive denominator");
  }
}

/**
 * Advance one authoritative 60 Hz character tick. The function does not mutate its inputs and
 * uses only integer fixed-point state, so identical states and inputs produce identical output.
 */
export function stepCharacter(
  state: CharacterState,
  input: CharacterInput,
  colliders: ColliderSource,
  tuning: CharacterTuning = DEFAULT_CHARACTER_TUNING
): CharacterState {
  assertTuning(tuning);
  assertFixedVector(state.position, "state.position");
  assertFixedVector(state.velocity, "state.velocity");
  assertNonNegativeInteger(state.coyoteTicksRemaining, "state.coyoteTicksRemaining");
  assertNonNegativeInteger(state.jumpBufferTicksRemaining, "state.jumpBufferTicksRemaining");

  const wasGrounded = state.grounded;
  let coyoteTicksRemaining = wasGrounded ? tuning.coyoteTicks : state.coyoteTicksRemaining;
  let jumpBufferTicksRemaining = input.jumpPressed
    ? tuning.jumpBufferTicks
    : state.jumpBufferTicksRemaining;

  const horizontal = input.horizontal === -1 ? -1 : input.horizontal === 1 ? 1 : 0;
  let velocityX = horizontal * tuning.moveSpeedPerTick;
  let velocityY = state.velocity.y;
  let jumpCutApplied = state.jumpCutApplied;
  let jumped = false;

  if (jumpBufferTicksRemaining > 0 && coyoteTicksRemaining > 0) {
    velocityY = -tuning.jumpSpeedPerTick;
    coyoteTicksRemaining = 0;
    jumpBufferTicksRemaining = 0;
    jumpCutApplied = !input.jumpHeld;
    if (jumpCutApplied) {
      velocityY = multiplyFixedByRatio(
        velocityY,
        tuning.jumpCutNumerator,
        tuning.jumpCutDenominator
      );
    }
    jumped = true;
  } else if (!input.jumpHeld && velocityY < 0 && !jumpCutApplied) {
    velocityY = multiplyFixedByRatio(velocityY, tuning.jumpCutNumerator, tuning.jumpCutDenominator);
    jumpCutApplied = true;
  }

  const gravityPerTick = velocityY < 0 ? tuning.riseGravityPerTick : tuning.fallGravityPerTick;
  velocityY = Math.min(velocityY + gravityPerTick, tuning.maxFallSpeedPerTick);
  assertFixedVelocity(velocityX, "resolved velocity.x");
  assertFixedVelocity(velocityY, "resolved velocity.y");

  const movement = moveAndCollide(
    {
      x: state.position.x,
      y: state.position.y,
      width: tuning.bodyWidth,
      height: tuning.bodyHeight
    },
    { x: velocityX, y: velocityY },
    colliders
  );

  if (movement.hitX) {
    velocityX = 0;
  }
  if (movement.hitCeiling) {
    velocityY = 0;
    jumpCutApplied = true;
  } else if (movement.hitGround) {
    velocityY = 0;
  }

  const grounded = movement.hitGround;
  if (grounded) {
    coyoteTicksRemaining = tuning.coyoteTicks;
    jumpCutApplied = false;
  } else if (!wasGrounded && !jumped) {
    coyoteTicksRemaining = Math.max(0, coyoteTicksRemaining - 1);
  }

  if (!jumped) {
    jumpBufferTicksRemaining = Math.max(0, jumpBufferTicksRemaining - 1);
  }

  assertFixedCoordinate(movement.position.x, "resolved position.x");
  assertFixedCoordinate(movement.position.y, "resolved position.y");
  return {
    position: movement.position,
    velocity: { x: velocityX, y: velocityY },
    grounded,
    coyoteTicksRemaining,
    jumpBufferTicksRemaining,
    jumpCutApplied
  };
}
