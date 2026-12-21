import { describe, expect, it, vi } from "vitest";
import { PROTOCOL_VERSION, type RoomState } from "@forest-ice-fire/shared";
import { createAppStore } from "./store";

function room(revision: number): RoomState {
  return {
    protocolVersion: PROTOCOL_VERSION,
    roomId: "room",
    roomCode: "ABC234",
    revision,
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
    reconnectCountdownMs: null,
    restartConfirmedPlayerIds: []
  };
}

describe("app store", () => {
  it("starts in the lobby and notifies subscribers", () => {
    const store = createAppStore();
    const listener = vi.fn();
    store.subscribe(listener);
    expect(store.getState()).toMatchObject({
      connection: "connecting",
      screen: "lobby",
      room: null,
      snapshot: null
    });
    store.setState({ screen: "room" });
    expect(listener).toHaveBeenCalledOnce();
  });

  it("rejects stale room revisions but accepts the same revision", () => {
    const store = createAppStore();
    store.setState({ room: room(3) });
    store.setState({ room: room(2) });
    expect(store.getState().room?.revision).toBe(3);
    store.setState({ room: room(3) });
    expect(store.getState().room?.revision).toBe(3);
  });

  it("keeps room and match when the connection changes and supports fatal errors", () => {
    const store = createAppStore({ room: room(1) });
    store.setState({ connection: "reconnecting" });
    expect(store.getState().room?.roomId).toBe("room");
    store.setState({ fatal: true, connection: "fatal" });
    expect(store.getState()).toMatchObject({ connection: "fatal", fatal: true });
  });
});
