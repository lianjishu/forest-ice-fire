import { describe, expect, it } from "vitest";
import { StaticColliderGrid, COLLISION_GRID_CELL_SIZE_FIXED } from "./broadphase.js";
import { createFixedRect, moveAndCollide, type StaticCollider } from "./collision.js";
import { toFixedPoint } from "./fixed-point.js";

function rect(x: number, y: number, width: number, height: number) {
  return createFixedRect(
    toFixedPoint(x),
    toFixedPoint(y),
    toFixedPoint(width),
    toFixedPoint(height)
  );
}

describe("StaticColliderGrid", () => {
  it("uses 128-pixel cells by default", () => {
    expect(COLLISION_GRID_CELL_SIZE_FIXED).toBe(toFixedPoint(128));
  });

  it("returns a collider once when it spans multiple cells", () => {
    const spanning: StaticCollider = { kind: "solid", bounds: rect(100, 100, 100, 100) };
    const grid = new StaticColliderGrid([spanning]);

    expect(grid.query(rect(0, 0, 256, 256))).toEqual([spanning]);
  });

  it("queries negative coordinates and excludes distant colliders", () => {
    const negative: StaticCollider = { kind: "solid", bounds: rect(-150, -150, 20, 20) };
    const distant: StaticCollider = { kind: "solid", bounds: rect(500, 500, 20, 20) };
    const grid = new StaticColliderGrid([negative, distant]);

    expect(grid.query(rect(-200, -200, 100, 100))).toEqual([negative]);
    expect(grid.query(rect(0, 0, 10, 10))).toEqual([]);
  });

  it("produces deterministic de-duplicated query order", () => {
    const first: StaticCollider = { kind: "solid", bounds: rect(0, 0, 200, 20) };
    const second: StaticCollider = { kind: "oneWay", bounds: rect(10, 10, 20, 20) };
    const grid = new StaticColliderGrid([first, second]);

    const firstResult = grid.query(rect(0, 0, 256, 128));
    const secondResult = grid.query(rect(0, 0, 256, 128));
    expect(firstResult).toEqual([first, second]);
    expect(secondResult).toEqual(firstResult);
  });

  it("works as the candidate source for swept movement", () => {
    const wall: StaticCollider = { kind: "solid", bounds: rect(15, 0, 1, 10) };
    const grid = new StaticColliderGrid([wall]);
    const result = moveAndCollide(rect(0, 0, 10, 10), { x: toFixedPoint(100), y: 0 }, grid);

    expect(result.position.x).toBe(toFixedPoint(5));
    expect(result.hitX).toBe(true);
  });
});
