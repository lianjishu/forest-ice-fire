import { describe, expect, it } from "vitest";
import {
  fromFixedPoint,
  FIXED_POINT_SCALE,
  LOGIC_TILE_SIZE_FIXED,
  MAX_FIXED_COORDINATE,
  multiplyFixedByRatio,
  pixelsToFixedAcceleration,
  pixelsToFixedVelocity,
  toFixedPoint
} from "./fixed-point.js";

describe("fixed-point conversion", () => {
  it("uses 256 subunits per pixel and a 32-pixel logic tile", () => {
    expect(FIXED_POINT_SCALE).toBe(256);
    expect(LOGIC_TILE_SIZE_FIXED).toBe(8192);
    expect(fromFixedPoint(LOGIC_TILE_SIZE_FIXED)).toBe(32);
  });

  it("converts pixels to the nearest subunit with symmetric rounding", () => {
    expect(toFixedPoint(0)).toBe(0);
    expect(toFixedPoint(1)).toBe(256);
    expect(toFixedPoint(-1)).toBe(-256);
    expect(toFixedPoint(0.5)).toBe(128);
    expect(toFixedPoint(-0.5)).toBe(-128);
    expect(toFixedPoint(1 / 512)).toBe(1);
    expect(toFixedPoint(-1 / 512)).toBe(-1);
    expect(toFixedPoint(1 / 1024)).toBe(0);
  });

  it("round-trips fixed-point values", () => {
    for (const value of [-1_000_000, -22.5, -1, 0, 0.25, 22.5, 1_000_000]) {
      expect(fromFixedPoint(toFixedPoint(value))).toBeCloseTo(value, 10);
    }
  });

  it("rejects non-finite and out-of-range coordinates", () => {
    expect(() => toFixedPoint(Number.NaN)).toThrow(RangeError);
    expect(() => toFixedPoint(Number.POSITIVE_INFINITY)).toThrow(RangeError);
    expect(() => toFixedPoint(1_000_001)).toThrow(RangeError);
    expect(() => fromFixedPoint(MAX_FIXED_COORDINATE + 1)).toThrow(RangeError);
    expect(() => fromFixedPoint(1.5)).toThrow(RangeError);
  });

  it("precomputes integer velocity and gravity increments per 60 Hz tick", () => {
    expect(pixelsToFixedVelocity(220)).toBe(939);
    expect(pixelsToFixedVelocity(560)).toBe(2389);
    expect(pixelsToFixedVelocity(720)).toBe(3072);
    expect(pixelsToFixedAcceleration(1600)).toBe(114);
    expect(pixelsToFixedAcceleration(2800)).toBe(199);
  });

  it("rejects unsafe velocity conversions", () => {
    expect(() => pixelsToFixedVelocity(10_001)).toThrow(RangeError);
    expect(() => pixelsToFixedAcceleration(Number.NaN)).toThrow(RangeError);
  });
});

describe("multiplyFixedByRatio", () => {
  it("applies exact integer ratios", () => {
    expect(multiplyFixedByRatio(256, 1, 2)).toBe(128);
    expect(multiplyFixedByRatio(-256, 1, 2)).toBe(-128);
    expect(multiplyFixedByRatio(2389, 1, 2)).toBe(1195);
    expect(multiplyFixedByRatio(-2389, 1, 2)).toBe(-1195);
    expect(multiplyFixedByRatio(10, 1, 3)).toBe(3);
    expect(multiplyFixedByRatio(-10, 1, 3)).toBe(-3);
  });

  it("rejects invalid ratios and unsafe products", () => {
    expect(() => multiplyFixedByRatio(256, 1, 0)).toThrow(RangeError);
    expect(() => multiplyFixedByRatio(256, 1.5, 2)).toThrow(RangeError);
    expect(() => multiplyFixedByRatio(Number.MAX_SAFE_INTEGER, 2, 1)).toThrow(RangeError);
  });
});
