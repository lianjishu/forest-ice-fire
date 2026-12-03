import {
  CHARACTER_BODY_HEIGHT,
  CHARACTER_BODY_WIDTH,
  FIXED_POINT_SCALE,
  fromFixedPoint,
  type GameSnapshot,
  type Level
} from "@forest-ice-fire/shared";

/**
 * Body size in pixels.
 *
 * The shared tuning constants are fixed-point subunits (22 px is stored as 5632). Phaser draws in
 * pixels, so every renderer must convert at the boundary - passing the raw constants to
 * `fillRoundedRect` draws a 5632x7680 rectangle that swallows the whole level.
 */
export const CHARACTER_RENDER_WIDTH = fromFixedPoint(CHARACTER_BODY_WIDTH);
export const CHARACTER_RENDER_HEIGHT = fromFixedPoint(CHARACTER_BODY_HEIGHT);

export interface RenderPlayer {
  playerId: string;
  x: number;
  y: number;
  /** Pixels per second; used only to pick a sprite pose, never for simulation. */
  vx: number;
  vy: number;
  grounded: boolean;
  element: "fire" | "ice";
  facing: -1 | 1;
  alive: boolean;
  invulnerable: boolean;
  local: boolean;
}

export interface RenderFrame {
  level: Level;
  players: readonly RenderPlayer[];
  collectedGemIds: readonly string[];
  activatedCheckpointIds: readonly string[];
}

export function toRenderPixel(fixedCoordinate: number): number {
  return fixedCoordinate / FIXED_POINT_SCALE;
}

export function snapshotToRenderPlayers(
  snapshot: GameSnapshot,
  localPlayerId: string | null,
  elements: ReadonlyMap<string, "fire" | "ice">
): RenderPlayer[] {
  return snapshot.players.map((player) => ({
    playerId: player.playerId,
    x: player.x,
    y: player.y,
    vx: player.vx,
    vy: player.vy,
    grounded: player.grounded,
    element: elements.get(player.playerId) ?? "fire",
    facing: player.facing,
    alive: player.alive,
    invulnerable: player.invulnerableTicks > 0,
    local: player.playerId === localPlayerId
  }));
}
