import { describe, expect, it } from "vitest";
import {
  aabbOverlap,
  createFixedRect,
  moveAndCollide,
  type FixedRect,
  type StaticCollider
} from "./collision.js";
import { toFixedPoint } from "./fixed-point.js";

function pxRect(x: number, y: number, width: number, height: number): FixedRect {
  return createFixedRect(
    toFixedPoint(x),
    toFixedPoint(y),
    toFixedPoint(width),
    toFixedPoint(height)
  );
}

function solid(x: number, y: number, width: number, height: number): StaticCollider {
  return { kind: "solid", bounds: pxRect(x, y, width, height) };
}

function oneWay(x: number, y: number, width: number, height: number): StaticCollider {
  return { kind: "oneWay", bounds: pxRect(x, y, width, height) };
}

describe("AABB overlap", () => {
  it("detects partial and contained overlaps", () => {
    expect(aabbOverlap(pxRect(0, 0, 10, 10), pxRect(5, 5, 10, 10))).toBe(true);
    expect(aabbOverlap(pxRect(0, 0, 10, 10), pxRect(2, 2, 2, 2))).toBe(true);
  });

  it("treats touching edges and separated rectangles as non-overlapping", () => {
    expect(aabbOverlap(pxRect(0, 0, 10, 10), pxRect(10, 0, 10, 10))).toBe(false);
    expect(aabbOverlap(pxRect(0, 0, 10, 10), pxRect(0, 10, 10, 10))).toBe(false);
    expect(aabbOverlap(pxRect(0, 0, 10, 10), pxRect(11, 0, 10, 10))).toBe(false);
  });
});

describe("moveAndCollide", () => {
  it("resolves movement to the right and left against solid walls", () => {
    const body = pxRect(0, 0, 10, 10);
    const wall = solid(15, -5, 2, 20);

    const right = moveAndCollide(body, { x: toFixedPoint(20), y: 0 }, [wall]);
    expect(right.position).toEqual({ x: toFixedPoint(5), y: 0 });
    expect(right.hitX).toBe(true);
    expect(right.hitY).toBe(false);

    const left = moveAndCollide(body, { x: toFixedPoint(-20), y: 0 }, [solid(-5, -5, 2, 20)]);
    expect(left.position).toEqual({ x: toFixedPoint(-3), y: 0 });
    expect(left.hitX).toBe(true);
  });

  it("does not collide with a wall that is outside the current movement", () => {
    const result = moveAndCollide(pxRect(0, 0, 10, 10), { x: toFixedPoint(2), y: 0 }, [
      solid(100, 0, 2, 10)
    ]);
    expect(result.position.x).toBe(toFixedPoint(2));
    expect(result.hitX).toBe(false);
  });

  it("resolves downward ground contact and upward ceiling contact", () => {
    const body = pxRect(0, 0, 10, 10);
    const ground = moveAndCollide(body, { x: 0, y: toFixedPoint(20) }, [solid(-10, 15, 40, 2)]);
    expect(ground.position.y).toBe(toFixedPoint(5));
    expect(ground.hitGround).toBe(true);
    expect(ground.hitCeiling).toBe(false);

    const ceiling = moveAndCollide(body, { x: 0, y: toFixedPoint(-20) }, [solid(-10, -7, 40, 2)]);
    expect(ceiling.position.y).toBe(toFixedPoint(-5));
    expect(ceiling.hitCeiling).toBe(true);
    expect(ceiling.hitGround).toBe(false);
  });

  it("resolves X before Y", () => {
    const body = pxRect(0, 0, 10, 10);
    const wall = solid(15, 0, 2, 5);
    const result = moveAndCollide(body, { x: toFixedPoint(20), y: toFixedPoint(20) }, [wall]);

    expect(result.position).toEqual({ x: toFixedPoint(5), y: toFixedPoint(20) });
    expect(result.hitX).toBe(true);
    expect(result.hitY).toBe(false);
  });

  it("passes upward through one-way platforms and lands while falling", () => {
    const platform = oneWay(0, 10, 40, 2);
    const upward = moveAndCollide(pxRect(0, 20, 10, 10), { x: 0, y: toFixedPoint(-20) }, [
      platform
    ]);
    expect(upward.position.y).toBe(toFixedPoint(0));
    expect(upward.hitY).toBe(false);

    const downward = moveAndCollide(pxRect(0, -5, 10, 10), { x: 0, y: toFixedPoint(20) }, [
      platform
    ]);
    expect(downward.position.y).toBe(0);
    expect(downward.hitGround).toBe(true);
  });

  it("does not snag a one-way platform when moving downward from below it", () => {
    const result = moveAndCollide(pxRect(0, 20, 10, 10), { x: 0, y: 320 }, [oneWay(0, 10, 40, 2)]);
    expect(result.position.y).toBe(toFixedPoint(20) + 320);
    expect(result.hitGround).toBe(false);
  });

  it("prevents horizontal tunnelling through a one-pixel wall", () => {
    const body = pxRect(0, 0, 10, 10);
    const result = moveAndCollide(body, { x: toFixedPoint(100), y: 0 }, [solid(15, 0, 1, 10)]);
    expect(result.position.x).toBe(toFixedPoint(5));
    expect(result.hitX).toBe(true);
  });

  it("prevents vertical tunnelling through a one-pixel platform at max fall speed", () => {
    const body = pxRect(0, 0, 10, 10);
    const result = moveAndCollide(body, { x: 0, y: toFixedPoint(12) }, [solid(0, 15, 40, 1)]);
    expect(result.position.y).toBe(toFixedPoint(5));
    expect(result.hitGround).toBe(true);
  });
});
