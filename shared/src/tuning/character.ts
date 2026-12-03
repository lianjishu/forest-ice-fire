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
/**
 * Launch speed.
 *
 * Raised from the starting value of 560 px/s after measuring the three levels. 560 px/s gives a
 * 93 px apex - only 5 px of clearance over the tightest 88 px rise, which leaves the body two or
 * three ticks to travel horizontally above the platform and caps every route's landing margin at
 * ~11 px. 620 px/s gives a 115 px apex and made every hop land correctly, but only with a
 * *running* takeoff that pressed jump right at the platform edge - and that takeoff depended on
 * input latency: on the tight hops the character ran off the ledge before the press was applied.
 *
 * 700 px/s is chosen for the *standing* takeoff the route driver now uses: the character walks to
 * a takeoff point that keeps a 14 px margin from the source platform's edge, stops, and jumps.
 * With `forest-step-7` and `ice-step-8` moved 16 px left (see the level data), every hop of every
 * level now lands at least 30 px from the nearer platform edge, and every gem is passed with at
 * least 10 px of overlap.
 */
export const CHARACTER_JUMP_SPEED_PER_TICK = pixelsToFixedVelocity(700);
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
