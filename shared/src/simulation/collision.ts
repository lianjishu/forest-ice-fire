import {
  assertFixedCoordinate,
  assertFixedVector,
  assertSafeInteger,
  MAX_FIXED_COORDINATE,
  type FixedVector
} from "./fixed-point.js";

/** An axis-aligned rectangle in fixed-point subunits. X/Y are the top-left corner. */
export interface FixedRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export type ColliderKind = "solid" | "oneWay";

/** A static level collider. One-way colliders only collide during downward movement. */
export interface StaticCollider {
  readonly kind: ColliderKind;
  readonly bounds: FixedRect;
}

/** Minimal candidate-query interface consumed by collision resolution. */
export interface CollisionQuery {
  query(bounds: FixedRect): readonly StaticCollider[];
}

export type ColliderSource = readonly StaticCollider[] | CollisionQuery;

export interface MovementResult {
  readonly position: FixedVector;
  readonly hitX: boolean;
  readonly hitY: boolean;
  readonly hitGround: boolean;
  readonly hitCeiling: boolean;
}

export function assertFixedRect(rect: FixedRect, name = "rect"): void {
  assertFixedCoordinate(rect.x, `${name}.x`);
  assertFixedCoordinate(rect.y, `${name}.y`);
  assertSafeInteger(rect.width, `${name}.width`);
  assertSafeInteger(rect.height, `${name}.height`);
  if (rect.width <= 0 || rect.height <= 0) {
    throw new RangeError(`${name} dimensions must be positive`);
  }
  if (rect.x + rect.width > MAX_FIXED_COORDINATE || rect.y + rect.height > MAX_FIXED_COORDINATE) {
    throw new RangeError(`${name} exceeds the fixed-point coordinate range`);
  }
}

export function createFixedRect(x: number, y: number, width: number, height: number): FixedRect {
  const rect = { x, y, width, height };
  assertFixedRect(rect);
  return rect;
}

export function aabbOverlap(a: FixedRect, b: FixedRect): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

function rangesOverlap(aStart: number, aSize: number, bStart: number, bSize: number): boolean {
  return aStart < bStart + bSize && aStart + aSize > bStart;
}

function assertMovementInput(body: FixedRect, delta: FixedVector): void {
  assertFixedRect(body, "body");
  assertFixedVector(delta, "delta");
  assertFixedCoordinate(body.x + delta.x, "destination.x");
  assertFixedCoordinate(body.y + delta.y, "destination.y");
  assertFixedCoordinate(body.x + delta.x + body.width, "destination.right");
  assertFixedCoordinate(body.y + delta.y + body.height, "destination.bottom");
}

function sweepBounds(body: FixedRect, delta: FixedVector): FixedRect {
  const endX = body.x + delta.x;
  const endY = body.y + delta.y;
  return {
    x: Math.min(body.x, endX),
    y: Math.min(body.y, endY),
    width: Math.abs(delta.x) + body.width,
    height: Math.abs(delta.y) + body.height
  };
}

function queryCandidates(source: ColliderSource, bounds: FixedRect): readonly StaticCollider[] {
  return Array.isArray(source) ? source : (source as CollisionQuery).query(bounds);
}

function resolveX(
  body: FixedRect,
  deltaX: number,
  candidates: readonly StaticCollider[]
): { x: number; hit: boolean } {
  if (deltaX === 0) {
    return { x: body.x, hit: false };
  }

  let contact = deltaX > 0 ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY;
  for (const collider of candidates) {
    if (collider.kind !== "solid") {
      continue;
    }
    const bounds = collider.bounds;
    if (!rangesOverlap(body.y, body.height, bounds.y, bounds.height)) {
      continue;
    }

    if (deltaX > 0 && body.x + body.width <= bounds.x) {
      const candidate = bounds.x - body.width;
      if (candidate <= body.x + deltaX) {
        contact = Math.min(contact, candidate);
      }
    } else if (deltaX < 0 && body.x >= bounds.x + bounds.width) {
      const candidate = bounds.x + bounds.width;
      if (candidate >= body.x + deltaX) {
        contact = Math.max(contact, candidate);
      }
    }
  }

  if (Number.isFinite(contact)) {
    return { x: contact, hit: true };
  }
  return { x: body.x + deltaX, hit: false };
}

function resolveY(
  body: FixedRect,
  deltaY: number,
  candidates: readonly StaticCollider[]
): { y: number; hitGround: boolean; hitCeiling: boolean } {
  if (deltaY === 0) {
    return { y: body.y, hitGround: false, hitCeiling: false };
  }

  if (deltaY > 0) {
    let contact = Number.POSITIVE_INFINITY;
    for (const collider of candidates) {
      const bounds = collider.bounds;
      if (!rangesOverlap(body.x, body.width, bounds.x, bounds.width)) {
        continue;
      }
      if (body.y + body.height > bounds.y) {
        continue;
      }

      const candidate = bounds.y - body.height;
      if (candidate <= body.y + deltaY) {
        contact = Math.min(contact, candidate);
      }
    }

    if (Number.isFinite(contact)) {
      return { y: contact, hitGround: true, hitCeiling: false };
    }
    return { y: body.y + deltaY, hitGround: false, hitCeiling: false };
  }

  let contact = Number.NEGATIVE_INFINITY;
  for (const collider of candidates) {
    if (collider.kind !== "solid") {
      continue;
    }
    const bounds = collider.bounds;
    if (!rangesOverlap(body.x, body.width, bounds.x, bounds.width)) {
      continue;
    }
    if (body.y < bounds.y + bounds.height) {
      continue;
    }

    const candidate = bounds.y + bounds.height;
    if (candidate >= body.y + deltaY) {
      contact = Math.max(contact, candidate);
    }
  }

  if (Number.isFinite(contact)) {
    return { y: contact, hitGround: false, hitCeiling: true };
  }
  return { y: body.y + deltaY, hitGround: false, hitCeiling: false };
}

/**
 * Sweep a body against static colliders, resolving X before Y. Swept contact checks prevent
 * tunnelling even when a single tick crosses a thin collider.
 */
export function moveAndCollide(
  body: FixedRect,
  delta: FixedVector,
  colliders: ColliderSource
): MovementResult {
  assertMovementInput(body, delta);
  const candidates = queryCandidates(colliders, sweepBounds(body, delta));

  const xResult = resolveX(body, delta.x, candidates);
  const bodyAfterX: FixedRect = { ...body, x: xResult.x };
  const yResult = resolveY(bodyAfterX, delta.y, candidates);

  assertFixedRect({ ...body, x: xResult.x, y: yResult.y }, "resolved body");
  return {
    position: { x: xResult.x, y: yResult.y },
    hitX: xResult.hit,
    hitY: yResult.hitGround || yResult.hitCeiling,
    hitGround: yResult.hitGround,
    hitCeiling: yResult.hitCeiling
  };
}
