import {
  CHARACTER_BODY_HEIGHT,
  CHARACTER_BODY_WIDTH,
  FIXED_POINT_SCALE,
  elementForCharacter,
  fromFixedPoint,
  type Character,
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

/** Used when a player has no character yet (older room state, missing map entry). */
export const FALLBACK_CHARACTER: Character = "fire-kenney";

export interface RenderPlayer {
  playerId: string;
  x: number;
  y: number;
  /** Pixels per second; used only to pick a sprite pose, never for simulation. */
  vx: number;
  vy: number;
  grounded: boolean;
  /** The chosen character; the renderer dispatches on it to pick a sprite set. */
  character: Character;
  /** Derived from `character`; kept for gems, camera and HUD code that still thinks in elements. */
  element: "fire" | "ice";
  facing: -1 | 1;
  alive: boolean;
  invulnerable: boolean;
  local: boolean;
  /** True while the level is cleared; option A plays its cheer poses. */
  cheering?: boolean;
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

/** Pick the character of one player, falling back to the classic fire sprite. */
export function characterForPlayer(
  characters: ReadonlyMap<string, Character>,
  playerId: string
): Character {
  return characters.get(playerId) ?? FALLBACK_CHARACTER;
}

export function snapshotToRenderPlayers(
  snapshot: GameSnapshot,
  localPlayerId: string | null,
  characters: ReadonlyMap<string, Character>
): RenderPlayer[] {
  return snapshot.players.map((player) => {
    const character = characterForPlayer(characters, player.playerId);
    return {
      playerId: player.playerId,
      x: player.x,
      y: player.y,
      vx: player.vx,
      vy: player.vy,
      grounded: player.grounded,
      character,
      element: elementForCharacter(character),
      facing: player.facing,
      alive: player.alive,
      invulnerable: player.invulnerableTicks > 0,
      local: player.playerId === localPlayerId
    };
  });
}
