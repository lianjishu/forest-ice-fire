import { COLLISION_GRID_CELL_SIZE } from "../protocol/constants.js";
import {
  assertFixedRect,
  type CollisionQuery,
  type FixedRect,
  type StaticCollider
} from "./collision.js";
import { assertSafeInteger, toFixedPoint } from "./fixed-point.js";

export const COLLISION_GRID_CELL_SIZE_FIXED = toFixedPoint(COLLISION_GRID_CELL_SIZE);

function cellKey(x: number, y: number): string {
  return `${x},${y}`;
}

/**
 * Immutable-after-construction uniform grid for static level colliders. Queries are deterministic
 * and de-duplicated when a collider spans multiple cells.
 */
export class StaticColliderGrid implements CollisionQuery {
  private readonly cells = new Map<string, readonly StaticCollider[]>();
  private readonly cellSize: number;

  constructor(colliders: readonly StaticCollider[], cellSize = COLLISION_GRID_CELL_SIZE_FIXED) {
    assertSafeInteger(cellSize, "cellSize");
    if (cellSize <= 0) {
      throw new RangeError("cellSize must be positive");
    }
    this.cellSize = cellSize;

    const mutableCells = new Map<string, StaticCollider[]>();
    for (const collider of colliders) {
      assertFixedRect(collider.bounds, "collider.bounds");
      const bounds = collider.bounds;
      const minCellX = Math.floor(bounds.x / cellSize);
      const maxCellX = Math.floor((bounds.x + bounds.width) / cellSize);
      const minCellY = Math.floor(bounds.y / cellSize);
      const maxCellY = Math.floor((bounds.y + bounds.height) / cellSize);

      for (let cellY = minCellY; cellY <= maxCellY; cellY += 1) {
        for (let cellX = minCellX; cellX <= maxCellX; cellX += 1) {
          const key = cellKey(cellX, cellY);
          const cell = mutableCells.get(key);
          if (cell) {
            cell.push(collider);
          } else {
            mutableCells.set(key, [collider]);
          }
        }
      }
    }

    for (const [key, cell] of mutableCells) {
      this.cells.set(key, Object.freeze(cell.slice()));
    }
  }

  query(bounds: FixedRect): readonly StaticCollider[] {
    assertFixedRect(bounds, "query.bounds");
    const minCellX = Math.floor(bounds.x / this.cellSize);
    const maxCellX = Math.floor((bounds.x + bounds.width) / this.cellSize);
    const minCellY = Math.floor(bounds.y / this.cellSize);
    const maxCellY = Math.floor((bounds.y + bounds.height) / this.cellSize);
    const result: StaticCollider[] = [];
    const seen = new Set<StaticCollider>();

    for (let cellY = minCellY; cellY <= maxCellY; cellY += 1) {
      for (let cellX = minCellX; cellX <= maxCellX; cellX += 1) {
        const cell = this.cells.get(cellKey(cellX, cellY));
        if (!cell) {
          continue;
        }
        for (const collider of cell) {
          if (!seen.has(collider)) {
            seen.add(collider);
            result.push(collider);
          }
        }
      }
    }

    return result;
  }
}
