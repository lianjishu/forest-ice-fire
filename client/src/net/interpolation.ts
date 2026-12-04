import type { GameSnapshot, SnapshotPlayer } from "@forest-ice-fire/shared";

export function interpolateRemote(
  before: GameSnapshot,
  after: GameSnapshot | null,
  alpha: number,
  localPlayerId: string
): GameSnapshot {
  if (!after) return before;
  const clamped = Math.max(0, Math.min(1, alpha));
  return {
    ...after,
    players: after.players.map((player) => {
      if (player.playerId === localPlayerId) return player;
      const previous = before.players.find((candidate) => candidate.playerId === player.playerId);
      if (!previous) return player;
      return interpolatePlayer(previous, player, clamped);
    })
  };
}

function interpolatePlayer(
  before: SnapshotPlayer,
  after: SnapshotPlayer,
  alpha: number
): SnapshotPlayer {
  return {
    ...after,
    x: before.x + (after.x - before.x) * alpha,
    y: before.y + (after.y - before.y) * alpha
  };
}
