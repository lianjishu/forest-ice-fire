import {
  pixelsToFixedAcceleration,
  pixelsToFixedVelocity,
  toFixedPoint
} from "../simulation/fixed-point.js";

export interface CharacterTuning {
  /** Body dimensions in fixed-point subunits. */
  readonly bodyWidth: number;
  readonly bodyHeight: number;
  /** Horizontal velocity in fixed-point subunits per tick. */
  readonly moveSpeedPerTick: number;
  /** Upward launch speed in fixed-point subunits per tick (stored as a positive magnitude). */
  readonly jumpSpeedPerTick: number;
  /** Gravity increments in fixed-point velocity subunits per tick. */
  readonly riseGravityPerTick: number;
  readonly fallGravityPerTick: number;
  readonly maxFallSpeedPerTick: number;
  readonly coyoteTicks: number;
  readonly jumpBufferTicks: number;
  /** Released-jump multiplier represented as an exact integer ratio. */
  readonly jumpCutNumerator: number;
  readonly jumpCutDenominator: number;
}

export const CHARACTER_BODY_WIDTH = toFixedPoint(22);
export const CHARACTER_BODY_HEIGHT = toFixedPoint(30);
export const CHARACTER_MOVE_SPEED_PER_TICK = pixelsToFixedVelocity(220);
export const CHARACTER_JUMP_SPEED_PER_TICK = pixelsToFixedVelocity(560);
export const CHARACTER_RISE_GRAVITY_PER_TICK = pixelsToFixedAcceleration(1600);
export const CHARACTER_FALL_GRAVITY_PER_TICK = pixelsToFixedAcceleration(2800);
export const CHARACTER_MAX_FALL_SPEED_PER_TICK = pixelsToFixedVelocity(720);
export const CHARACTER_COYOTE_TICKS = 6;
export const CHARACTER_JUMP_BUFFER_TICKS = 7;
export const CHARACTER_JUMP_CUT_NUMERATOR = 1;
export const CHARACTER_JUMP_CUT_DENOMINATOR = 2;

export const DEFAULT_CHARACTER_TUNING: CharacterTuning = Object.freeze({
  bodyWidth: CHARACTER_BODY_WIDTH,
  bodyHeight: CHARACTER_BODY_HEIGHT,
  moveSpeedPerTick: CHARACTER_MOVE_SPEED_PER_TICK,
  jumpSpeedPerTick: CHARACTER_JUMP_SPEED_PER_TICK,
  riseGravityPerTick: CHARACTER_RISE_GRAVITY_PER_TICK,
  fallGravityPerTick: CHARACTER_FALL_GRAVITY_PER_TICK,
  maxFallSpeedPerTick: CHARACTER_MAX_FALL_SPEED_PER_TICK,
  coyoteTicks: CHARACTER_COYOTE_TICKS,
  jumpBufferTicks: CHARACTER_JUMP_BUFFER_TICKS,
  jumpCutNumerator: CHARACTER_JUMP_CUT_NUMERATOR,
  jumpCutDenominator: CHARACTER_JUMP_CUT_DENOMINATOR
});
