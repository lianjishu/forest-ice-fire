import { describe, expect, it } from "vitest";
import {
  PROTOCOL_VERSION,
  type MatchAborted,
  type MatchCompleted,
  type RoomState
} from "@forest-ice-fire/shared";
import { deriveResultStats } from "./result-stats";

function room(localElement: "fire" | "ice" = "fire"): RoomState {
  const players = [
    { playerId: "p2", displayName: "Guest", element: localElement },
    { playerId: "p1", displayName: "Host", element: localElement === "fire" ? "ice" : "fire" }
  ] as const;
  return {
    protocolVersion: PROTOCOL_VERSION,
    roomId: "room",
    roomCode: "ABC234",
    revision: 1,
    phase: "completed",
    hostPlayerId: "p1",
    levelId: null,
    players: players.map((player) => ({
      ...player,
      character: player.element === "fire" ? ("fire-kenney" as const) : ("ice-kenney" as const),
      ready: true,
      connectionState: "connected",
      connectionEpoch: 1
    })),
    restartConfirmedPlayerIds: [],
    reconnectCountdownMs: null
  };
}

const completed: MatchCompleted = {
  protocolVersion: PROTOCOL_VERSION,
  roomId: "room",
  runId: "run",
  elapsedTicks: 7_260,
  totalDeaths: [4, 9],
  collectedGems: [11, 14]
};

describe("result stats", () => {
  it.each(["fire", "ice"] as const)(
    "maps tuple indices to room player order regardless of local element %s",
    (element) => {
      expect(deriveResultStats(room(element), completed)).toEqual({
        kind: "completed",
        elapsedTicks: 7_260,
        rows: [
          { playerId: "p2", displayName: "Guest", element, collectedGems: 11, totalDeaths: 4 },
          {
            playerId: "p1",
            displayName: "Host",
            element: element === "fire" ? "ice" : "fire",
            collectedGems: 14,
            totalDeaths: 9
          }
        ]
      });
    }
  );

  it.each([
    ["player-left", "有玩家离开"],
    ["opponent-timeout", "同伴连接超时"],
    ["server-shutdown", "服务器关闭"]
  ] as const)("preserves aborted reason %s", (reason, label) => {
    const aborted: MatchAborted = {
      protocolVersion: PROTOCOL_VERSION,
      roomId: "room",
      runId: "run",
      reason
    };
    expect(deriveResultStats(room(), aborted)).toEqual({ kind: "aborted", reason, label });
  });

  it("returns null without a result or room", () => {
    expect(deriveResultStats(null, completed)).toBeNull();
    expect(deriveResultStats(room(), null)).toBeNull();
  });
});
