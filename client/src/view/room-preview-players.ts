import { getLevel, type RoomState } from "@forest-ice-fire/shared";
import type { RenderPlayer } from "./render-state";

export function createRoomPreviewPlayers(
  room: RoomState | null,
  localPlayerId: string | null
): RenderPlayer[] {
  if (!room) return [];
  const spawns = getLevel("forest-01").level.spawns;
  return room.players.map((player) => {
    const spawn = spawns[player.element];
    return {
      playerId: player.playerId,
      x: spawn.x,
      y: spawn.y,
      vx: 0,
      vy: 0,
      grounded: true,
      character: player.character,
      element: player.element,
      facing: 1,
      alive: true,
      invulnerable: false,
      local: player.playerId === localPlayerId
    };
  });
}
