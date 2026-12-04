import type { MatchAborted, MatchCompleted, RoomState } from "@forest-ice-fire/shared";

export interface ResultPlayerStats {
  playerId: string;
  displayName: string;
  element: "fire" | "ice";
  collectedGems: number;
  totalDeaths: number;
}

export type ResultStats =
  | { kind: "completed"; elapsedTicks: number; rows: ResultPlayerStats[] }
  | { kind: "aborted"; reason: MatchAborted["reason"]; label: string };

const ABORTED_LABELS: Record<MatchAborted["reason"], string> = {
  "player-left": "有玩家离开",
  "opponent-timeout": "同伴连接超时",
  "server-shutdown": "服务器关闭"
};

export function deriveResultStats(
  room: RoomState | null,
  result: MatchCompleted | MatchAborted | null
): ResultStats | null {
  if (!room || !result) return null;
  if (!("elapsedTicks" in result)) {
    return { kind: "aborted", reason: result.reason, label: ABORTED_LABELS[result.reason] };
  }
  return {
    kind: "completed",
    elapsedTicks: result.elapsedTicks,
    rows: room.players.slice(0, result.collectedGems.length).map((player, index) => ({
      playerId: player.playerId,
      displayName: player.displayName,
      element: player.element,
      collectedGems: result.collectedGems[index]!,
      totalDeaths: result.totalDeaths[index]!
    }))
  };
}
