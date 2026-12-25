import { PROTOCOL_VERSION, type RoomState } from "@forest-ice-fire/shared";

export function createTestRoom(overrides: Partial<RoomState> = {}): RoomState {
  return {
    protocolVersion: PROTOCOL_VERSION,
    roomId: "room",
    roomCode: "ABC234",
    revision: 1,
    phase: "waiting",
    hostPlayerId: "p1",
    levelId: null,
    players: [
      {
        playerId: "p1",
        displayName: "Host",
        element: "fire",
        character: "fire-kenney",
        ready: false,
        connectionState: "connected",
        connectionEpoch: 1
      }
    ],
    restartConfirmedPlayerIds: [],
    reconnectCountdownMs: null,
    ...overrides
  };
}
