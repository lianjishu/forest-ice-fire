import { getLevel, type GameSnapshot, type RoomState } from "@forest-ice-fire/shared";

export interface HudPlayerStats {
  playerId: string;
  displayName: string;
  element: "fire" | "ice";
  collected: number;
  total: number;
  deaths: number;
}

export function deriveHudPlayerStats(
  room: RoomState | null,
  snapshot: GameSnapshot | null
): HudPlayerStats[] {
  if (!room || !snapshot) return [];
  const level = getLevel(snapshot.levelId).level;
  const collectedIds = new Set(snapshot.collectedGemIds);
  return room.players.map((player) => {
    const gems = level.gems.filter((gem) => gem.element === player.element);
    return {
      playerId: player.playerId,
      displayName: player.displayName,
      element: player.element,
      collected: gems.filter((gem) => collectedIds.has(gem.id)).length,
      total: gems.length,
      deaths:
        snapshot.players.find((candidate) => candidate.playerId === player.playerId)?.deaths ?? 0
    };
  });
}
