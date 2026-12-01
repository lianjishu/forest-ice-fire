import type { Level } from "./schema.js";
import { pointInsideRect, rectInsideWorld, rectsOverlap, type Rect } from "./geometry.js";
import { measureJumpMetrics } from "../simulation/jump-metrics.js";
import { fromFixedPoint } from "../simulation/fixed-point.js";
import { DEFAULT_CHARACTER_TUNING } from "../tuning/character.js";

export interface LevelValidationIssue {
  code:
    | "DUPLICATE_ID"
    | "OUT_OF_BOUNDS"
    | "INVALID_SIZE"
    | "BURIED_OBJECT"
    | "HAZARD_OVERLAP"
    | "MISSING_ELEMENT_CONTENT"
    | "UNREACHABLE_CONTENT"
    | "INVALID_EXIT";
  message: string;
  objectId?: string;
}

const jumpMetrics = measureJumpMetrics();
const bodyWidthPx = fromFixedPoint(DEFAULT_CHARACTER_TUNING.bodyWidth);
const bodyHeightPx = fromFixedPoint(DEFAULT_CHARACTER_TUNING.bodyHeight);

// Leave a small discrete-collision safety margin instead of accepting exact apex/edge contact.
const JUMP_REACH_SAFETY_MARGIN_PX = 1;
const JUMP_RISE_SAFETY_MARGIN_PX = 1;
const MAX_ROUTE_GAP_PX = jumpMetrics.horizontalReachPx - JUMP_REACH_SAFETY_MARGIN_PX;
const MAX_ROUTE_RISE_PX = jumpMetrics.apexPx - JUMP_RISE_SAFETY_MARGIN_PX;

// A collected rect can overlap the character from standing height through its measured apex.
const CONTENT_ACCESS_VERTICAL_TOLERANCE_PX = 0;
const MAX_CONTENT_HEIGHT_ABOVE_PLATFORM_PX =
  jumpMetrics.apexPx + bodyHeightPx + CONTENT_ACCESS_VERTICAL_TOLERANCE_PX;

// Spawns are authoritative top-left body positions: require real support and exact foot contact.
const SPAWN_EDGE_OVERLAP_PX = 1;
const SPAWN_VERTICAL_TOLERANCE_PX = 0;

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value !== null && typeof value === "object") {
    const source = value as Record<string, unknown>;
    return Object.fromEntries(
      Object.keys(source)
        .sort()
        .map((key) => [key, canonicalize(source[key])])
    );
  }
  return value;
}

export function computeLevelHash(level: Omit<Level, "id" | "version"> | Level): string {
  const source = { ...level } as Record<string, unknown>;
  delete source.id;
  delete source.version;
  const serialized = JSON.stringify(canonicalize(source));
  let hash = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;
  for (let index = 0; index < serialized.length; index += 1) {
    hash ^= BigInt(serialized.charCodeAt(index));
    hash = (hash * prime) & mask;
  }
  return hash.toString(16).padStart(16, "0");
}

function platformAccessPlatforms(level: Level): number[] {
  const adjacency = level.platforms.map(() => new Set<number>());
  for (let left = 0; left < level.platforms.length; left += 1) {
    for (let right = left + 1; right < level.platforms.length; right += 1) {
      const a = level.platforms[left];
      const b = level.platforms[right];
      if (!a || !b) continue;
      const horizontalGap = Math.max(0, b.x - (a.x + a.width), a.x - (b.x + b.width));
      const rise = a.y - b.y;
      // Downward routes need no separate gravity constant: falling only increases airtime.
      if (horizontalGap <= MAX_ROUTE_GAP_PX && rise <= MAX_ROUTE_RISE_PX) {
        adjacency[left]?.add(right);
        adjacency[right]?.add(left);
      }
    }
  }

  const reachable = new Set<number>();
  const queue: number[] = [];
  for (let index = 0; index < level.platforms.length; index += 1) {
    const platform = level.platforms[index];
    if (!platform) continue;
    for (const spawn of Object.values(level.spawns)) {
      if (
        spawn.x <= platform.x + platform.width - SPAWN_EDGE_OVERLAP_PX &&
        spawn.x + bodyWidthPx >= platform.x + SPAWN_EDGE_OVERLAP_PX &&
        Math.abs(spawn.y + bodyHeightPx - platform.y) <= SPAWN_VERTICAL_TOLERANCE_PX
      ) {
        reachable.add(index);
        queue.push(index);
      }
    }
  }

  for (let cursor = 0; cursor < queue.length; cursor += 1) {
    const current = queue[cursor];
    if (current === undefined) continue;
    for (const neighbor of adjacency[current] ?? []) {
      if (!reachable.has(neighbor)) {
        reachable.add(neighbor);
        queue.push(neighbor);
      }
    }
  }
  return [...reachable];
}

function hasAccess(level: Level, object: Rect, reachablePlatforms: number[]): boolean {
  return reachablePlatforms.some((index) => {
    const platform = level.platforms[index];
    if (!platform) return false;
    const horizontalDistance = Math.max(
      0,
      object.x - (platform.x + platform.width),
      platform.x - (object.x + object.width)
    );
    const bottomDistanceFromPlatform = object.y + object.height - platform.y;
    const withinVerticalAccess =
      bottomDistanceFromPlatform >= 0 ||
      -bottomDistanceFromPlatform <= MAX_CONTENT_HEIGHT_ABOVE_PLATFORM_PX;
    return horizontalDistance <= MAX_ROUTE_GAP_PX && withinVerticalAccess;
  });
}

function isImmune(element: "fire" | "ice", kind: Level["hazards"][number]["kind"]): boolean {
  return (element === "fire" && kind === "lava") || (element === "ice" && kind === "water");
}

function requiredObjectRect(
  object: Level["gems"][number] | Level["checkpoints"][number] | Level["exits"][number]
): Rect {
  return "width" in object ? object : { ...object, width: 12, height: 12 };
}

export function validateLevel(level: Level): LevelValidationIssue[] {
  const issues: LevelValidationIssue[] = [];
  const ids = new Set<string>();
  const allObjects = [
    ...level.platforms,
    ...level.hazards,
    ...level.gems,
    ...level.checkpoints,
    ...level.exits,
    ...level.decorations,
    ...level.teachingHints
  ];

  for (const object of allObjects) {
    if (ids.has(object.id)) {
      issues.push({
        code: "DUPLICATE_ID",
        objectId: object.id,
        message: `Duplicate object id: ${object.id}`
      });
    }
    ids.add(object.id);
  }

  for (const platform of level.platforms) {
    if (platform.width < 16 || platform.height < 8) {
      issues.push({
        code: "INVALID_SIZE",
        objectId: platform.id,
        message: "Platform is too small"
      });
    }
    if (!rectInsideWorld(platform, level.worldWidth, level.worldHeight)) {
      issues.push({
        code: "OUT_OF_BOUNDS",
        objectId: platform.id,
        message: "Platform is outside the world"
      });
    }
  }

  for (const hazard of level.hazards) {
    if (!rectInsideWorld(hazard, level.worldWidth, level.worldHeight)) {
      issues.push({
        code: "OUT_OF_BOUNDS",
        objectId: hazard.id,
        message: "Hazard is outside the world"
      });
    }
  }

  const solids = level.platforms.filter((platform) => !platform.oneWay);
  const requiredObjects = [...level.gems, ...level.checkpoints, ...level.exits];
  for (const object of requiredObjects) {
    const rect = requiredObjectRect(object);
    if (!rectInsideWorld(rect, level.worldWidth, level.worldHeight)) {
      issues.push({
        code: "OUT_OF_BOUNDS",
        objectId: object.id,
        message: "Required object is outside the world"
      });
    }
    if (solids.some((solid) => rectsOverlap(rect, solid))) {
      issues.push({
        code: "BURIED_OBJECT",
        objectId: object.id,
        message: "Required object overlaps a solid platform"
      });
    }
  }

  for (const element of ["fire", "ice"] as const) {
    const spawn = level.spawns[element];
    const spawnRect = { ...spawn, width: 22, height: 30 };
    if (!rectInsideWorld(spawnRect, level.worldWidth, level.worldHeight)) {
      issues.push({
        code: "OUT_OF_BOUNDS",
        objectId: `${element}-spawn`,
        message: "Spawn is outside the world"
      });
    }
    if (solids.some((solid) => rectsOverlap(spawnRect, solid))) {
      issues.push({
        code: "BURIED_OBJECT",
        objectId: `${element}-spawn`,
        message: "Spawn overlaps a solid platform"
      });
    }
    if (
      level.hazards.some(
        (hazard) => rectsOverlap(spawnRect, hazard) && !isImmune(element, hazard.kind)
      )
    ) {
      issues.push({
        code: "HAZARD_OVERLAP",
        objectId: `${element}-spawn`,
        message: "Spawn overlaps a lethal hazard"
      });
    }
    if (!level.gems.some((gem) => gem.element === element)) {
      issues.push({ code: "MISSING_ELEMENT_CONTENT", message: `${element} has no gems` });
    }
    if (level.exits.filter((exit) => exit.element === element).length !== 1) {
      issues.push({ code: "INVALID_EXIT", message: `${element} must have exactly one exit` });
    }
  }

  for (const checkpoint of level.checkpoints) {
    if (
      level.hazards.some(
        (hazard) => rectsOverlap(checkpoint, hazard) && !isImmune(checkpoint.element, hazard.kind)
      )
    ) {
      issues.push({
        code: "HAZARD_OVERLAP",
        objectId: checkpoint.id,
        message: "Checkpoint overlaps a lethal hazard"
      });
    }
  }

  const reachablePlatforms = platformAccessPlatforms(level);
  for (const object of requiredObjects) {
    const rect = requiredObjectRect(object);
    if (!hasAccess(level, rect, reachablePlatforms)) {
      issues.push({
        code: "UNREACHABLE_CONTENT",
        objectId: object.id,
        message: "No reachable platform near required object"
      });
    }
  }

  for (const hint of level.teachingHints) {
    if (
      !pointInsideRect(hint.x, hint.y, {
        x: 0,
        y: 0,
        width: level.worldWidth,
        height: level.worldHeight
      })
    ) {
      issues.push({
        code: "OUT_OF_BOUNDS",
        objectId: hint.id,
        message: "Teaching hint is outside the world"
      });
    }
  }

  return issues;
}
