import { FIXED_POINT_SCALE, LOGIC_TILE_SIZE, TICK_RATE_HZ } from "../protocol/constants.js";

export { FIXED_POINT_SCALE, LOGIC_TILE_SIZE, TICK_RATE_HZ };

/** Fixed-point coordinates are stored in subunits, with 256 subunits per pixel. */
export type FixedPoint = number;

/** Maximum world coordinate supported by the shared protocol: 1,000,000 pixels. */
export const MAX_FIXED_COORDINATE = 1_000_000 * FIXED_POINT_SCALE;

/** Maximum per-tick velocity magnitude: 10,000 pixels/second at 60 Hz. */
export const MAX_FIXED_VELOCITY = Math.round((10_000 * FIXED_POINT_SCALE) / TICK_RATE_HZ);

export interface FixedVector {
  readonly x: FixedPoint;
  readonly y: FixedPoint;
}

export function assertSafeInteger(value: number, name: string): asserts value is number {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`${name} must be a safe integer`);
  }
}

export function assertFixedCoordinate(value: number, name = "coordinate"): asserts value is number {
  assertSafeInteger(value, name);
  if (Math.abs(value) > MAX_FIXED_COORDINATE) {
    throw new RangeError(`${name} exceeds the fixed-point coordinate range`);
  }
}

export function assertFixedVelocity(value: number, name = "velocity"): asserts value is number {
  assertSafeInteger(value, name);
  if (Math.abs(value) > MAX_FIXED_VELOCITY) {
    throw new RangeError(`${name} exceeds the fixed-point velocity range`);
  }
}

export function assertFixedVector(value: FixedVector, name: string): void {
  assertFixedCoordinate(value.x, `${name}.x`);
  assertFixedCoordinate(value.y, `${name}.y`);
}

function roundHalfAwayFromZero(value: number): number {
  return value < 0 ? -Math.round(-value) : Math.round(value);
}

/** Convert pixels to the nearest fixed-point subunit, with halves rounded away from zero. */
export function toFixedPoint(pixels: number): FixedPoint {
  if (!Number.isFinite(pixels)) {
    throw new RangeError("pixels must be finite");
  }

  const scaled = pixels * FIXED_POINT_SCALE;
  const rounded = roundHalfAwayFromZero(scaled);
  assertFixedCoordinate(rounded, "fixed-point coordinate");
  return rounded;
}

/** Convert fixed-point subunits to pixels. */
export function fromFixedPoint(value: FixedPoint): number {
  assertFixedCoordinate(value);
  return value / FIXED_POINT_SCALE;
}

/** Convert pixels/second to integer fixed-point subunits per 60 Hz tick. */
export function pixelsToFixedVelocity(pixelsPerSecond: number): FixedPoint {
  if (!Number.isFinite(pixelsPerSecond)) {
    throw new RangeError("pixelsPerSecond must be finite");
  }

  const perTick = (pixelsPerSecond * FIXED_POINT_SCALE) / TICK_RATE_HZ;
  const rounded = roundHalfAwayFromZero(perTick);
  assertFixedVelocity(rounded, "fixed-point velocity");
  return rounded;
}

/** Convert pixels/second² to integer fixed-point velocity subunits added per 60 Hz tick. */
export function pixelsToFixedAcceleration(pixelsPerSecondSquared: number): FixedPoint {
  if (!Number.isFinite(pixelsPerSecondSquared)) {
    throw new RangeError("pixelsPerSecondSquared must be finite");
  }

  const perTick = (pixelsPerSecondSquared * FIXED_POINT_SCALE) / (TICK_RATE_HZ * TICK_RATE_HZ);
  const rounded = roundHalfAwayFromZero(perTick);
  assertFixedVelocity(rounded, "fixed-point acceleration");
  return rounded;
}

/** Multiply a fixed-point value by an integer ratio without using floating-point state. */
export function multiplyFixedByRatio(
  value: FixedPoint,
  numerator: number,
  denominator: number
): FixedPoint {
  assertFixedVelocity(value);
  assertSafeInteger(numerator, "ratio numerator");
  assertSafeInteger(denominator, "ratio denominator");
  if (denominator <= 0) {
    throw new RangeError("ratio denominator must be positive");
  }

  const product = value * numerator;
  assertSafeInteger(product, "ratio product");
  const magnitude = Math.abs(product);
  const quotient = Math.floor(magnitude / denominator);
  const remainder = magnitude % denominator;
  const halfDenominator = Math.floor(denominator / 2) + (denominator % 2);
  const roundedMagnitude = quotient + (remainder >= halfDenominator ? 1 : 0);
  const rounded = product < 0 ? -roundedMagnitude : roundedMagnitude;
  assertFixedVelocity(rounded, "ratio result");
  return rounded;
}

export const LOGIC_TILE_SIZE_FIXED = toFixedPoint(LOGIC_TILE_SIZE);
