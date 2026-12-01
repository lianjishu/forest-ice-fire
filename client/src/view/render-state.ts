import { FIXED_POINT_SCALE, type GameSnapshot, type Level } from "@forest-ice-fire/shared";

export interface RenderPlayer {
  playerId: string;
  x: number;
  y: number;
  element: "fire" | "ice";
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
    element: elements.get(player.playerId) ?? "fire",
    alive: player.alive,
    invulnerable: player.invulnerableTicks > 0,
    local: player.playerId === localPlayerId
  }));
}
