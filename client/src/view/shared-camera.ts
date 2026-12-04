import {
  CHARACTER_BODY_HEIGHT,
  CHARACTER_BODY_WIDTH,
  fromFixedPoint,
  type Level
} from "@forest-ice-fire/shared";
import type { RenderPlayer } from "./render-state";

export interface SharedCameraViewport {
  width: number;
  height: number;
}

export interface SharedCameraState {
  x: number;
  y: number;
  zoom: number;
  separation: {
    visible: boolean;
    directionX: number;
    directionY: number;
    distance: number;
    edgeX: number;
    edgeY: number;
  };
}

export interface SharedCameraController {
  reset(players: readonly RenderPlayer[], level: Level): void;
  update(
    players: readonly RenderPlayer[],
    level: Level,
    viewport: SharedCameraViewport,
    dtSeconds: number
  ): SharedCameraState;
  setReducedMotion(reduced: boolean): void;
}

export interface SharedCameraOptions {
  deadzone?: { width: number; height: number };
  smoothingRate?: number;
  minZoom?: number;
  maxZoom?: number;
  padding?: number;
  separationThreshold?: number;
  indicatorInset?: number;
  reducedMotion?: boolean;
}

const BODY_HALF_WIDTH = fromFixedPoint(CHARACTER_BODY_WIDTH) / 2;
const BODY_HALF_HEIGHT = fromFixedPoint(CHARACTER_BODY_HEIGHT) / 2;

/**
 * Maximum zoom-in, i.e. the closest the camera gets when both players stand together.
 *
 * The canvas is 960x540, so zoom 2 showed only a 480x270 slice of the world - less than one
 * jump arc (the jump spans ~190 px horizontally and 153 px vertically) and, at ground level,
 * not even the next platform: the camera clamps to the level floor, leaving the view at
 * y 450..720 while `forest-step-5` sits at y 448. Players were jumping at a ledge they could
 * not see.
 *
 * 1.2 shows 800x450 world pixels: 31% of the 2560 px level width instead of 18%, two full jump
 * arcs of look-ahead, and the entire vertical play space (y 270..720) once the camera settles
 * against the floor. Anything above ~1.4 starts cropping the next platform off the top again.
 */
export const DEFAULT_MAX_ZOOM = 1.2;

interface Point {
  x: number;
  y: number;
}

function centerOf(player: RenderPlayer): Point {
  return { x: player.x + BODY_HALF_WIDTH, y: player.y + BODY_HALF_HEIGHT };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function createSharedCameraController(
  options: SharedCameraOptions = {}
): SharedCameraController {
  const deadzone = options.deadzone ?? { width: 96, height: 64 };
  const smoothingRate = options.smoothingRate ?? 8;
  const minZoom = options.minZoom ?? 0.5;
  const maxZoom = options.maxZoom ?? DEFAULT_MAX_ZOOM;
  const padding = options.padding ?? 64;
  const separationThreshold = options.separationThreshold ?? 160;
  const indicatorInset = options.indicatorInset ?? 28;
  let reducedMotion = options.reducedMotion ?? false;
  let focus: Point = { x: 0, y: 0 };
  let initialized = false;

  function reset(players: readonly RenderPlayer[], level: Level): void {
    const centers = players.filter((player) => player.alive).map(centerOf);
    focus = players.some((player) => player.alive)
      ? {
          x:
            (Math.min(...centers.map((point) => point.x)) +
              Math.max(...centers.map((point) => point.x))) /
            2,
          y:
            (Math.min(...centers.map((point) => point.y)) +
              Math.max(...centers.map((point) => point.y))) /
            2
        }
      : { x: level.worldWidth / 2, y: level.worldHeight / 2 };
    initialized = true;
  }

  function update(
    players: readonly RenderPlayer[],
    level: Level,
    viewport: SharedCameraViewport,
    dtSeconds: number
  ): SharedCameraState {
    if (!initialized) reset(players, level);
    const living = players.filter((player) => player.alive).map(centerOf);
    const centers = living.length ? living : [{ x: focus.x, y: focus.y }];
    const minX = Math.min(...centers.map((point) => point.x));
    const maxX = Math.max(...centers.map((point) => point.x));
    const minY = Math.min(...centers.map((point) => point.y));
    const maxY = Math.max(...centers.map((point) => point.y));
    const midpoint = { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
    const halfDeadzone = { x: deadzone.width / 2, y: deadzone.height / 2 };
    const deltaX = midpoint.x - focus.x;
    const deltaY = midpoint.y - focus.y;
    const desired = {
      x: focus.x + Math.sign(deltaX) * Math.max(0, Math.abs(deltaX) - halfDeadzone.x),
      y: focus.y + Math.sign(deltaY) * Math.max(0, Math.abs(deltaY) - halfDeadzone.y)
    };
    const blend = reducedMotion ? 1 : 1 - Math.exp(-smoothingRate * Math.max(0, dtSeconds));
    focus = {
      x: focus.x + (desired.x - focus.x) * blend,
      y: focus.y + (desired.y - focus.y) * blend
    };

    const contentWidth = maxX - minX + BODY_HALF_WIDTH * 2 + padding * 2;
    const contentHeight = maxY - minY + BODY_HALF_HEIGHT * 2 + padding * 2;
    const zoom = clamp(
      Math.min(viewport.width / contentWidth, viewport.height / contentHeight),
      minZoom,
      maxZoom
    );
    const halfView = { x: viewport.width / (2 * zoom), y: viewport.height / (2 * zoom) };
    const x =
      halfView.x * 2 >= level.worldWidth
        ? level.worldWidth / 2
        : clamp(focus.x, halfView.x, level.worldWidth - halfView.x);
    const y =
      halfView.y * 2 >= level.worldHeight
        ? level.worldHeight / 2
        : clamp(focus.y, halfView.y, level.worldHeight - halfView.y);

    const separation = {
      visible: false,
      directionX: 0,
      directionY: 0,
      distance: 0,
      edgeX: viewport.width / 2,
      edgeY: viewport.height / 2
    };
    if (living.length === 2) {
      // Stable player IDs keep direction independent of array order and local identity.
      const orderedPlayers = players
        .filter((player) => player.alive)
        .sort((a, b) => a.playerId.localeCompare(b.playerId));
      const ordered = orderedPlayers.map(centerOf);
      const dx = ordered[1]!.x - ordered[0]!.x;
      const dy = ordered[1]!.y - ordered[0]!.y;
      const distance = Math.hypot(dx, dy);
      separation.distance = distance;
      if (distance > separationThreshold) {
        const directionX = dx / distance;
        const directionY = dy / distance;
        const horizontalTime =
          directionX === 0
            ? Infinity
            : (viewport.width / 2 - indicatorInset) / Math.abs(directionX);
        const verticalTime =
          directionY === 0
            ? Infinity
            : (viewport.height / 2 - indicatorInset) / Math.abs(directionY);
        const edgeDistance = Math.min(horizontalTime, verticalTime);
        Object.assign(separation, {
          visible: true,
          directionX,
          directionY,
          distance,
          edgeX: viewport.width / 2 + directionX * edgeDistance,
          edgeY: viewport.height / 2 + directionY * edgeDistance
        });
      }
    }
    return { x, y, zoom, separation };
  }

  return {
    reset,
    update,
    setReducedMotion(value: boolean): void {
      reducedMotion = value;
    }
  };
}
