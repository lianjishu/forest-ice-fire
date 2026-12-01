import { describe, expect, it, vi } from "vitest";
import { PROTOCOL_VERSION, type ReconnectGranted, type RoomState } from "@forest-ice-fire/shared";
import { createAppStore } from "./store";
import { ScreenController } from "./screen-controller";

function room(revision = 1): RoomState {
  return {
    protocolVersion: 1,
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
        ready: false,
        connectionState: "connected",
        connectionEpoch: 1
      }
    ],
    reconnectCountdownMs: null
  };
}

const credentials: ReconnectGranted = {
  protocolVersion: 1,
  roomId: "room",
  playerId: "p1",
  connectionEpoch: 2,
  reconnectToken: "a".repeat(20)
};

function setup(session: { roomCode: string; reconnectToken: string } | null = null) {
  const store = createAppStore({ connection: "connected" });
  const saveRoomSession = vi.fn();
  const clearRoomSession = vi.fn();
  const emit = vi.fn();
  const controller = new ScreenController(store, {
    emit,
    saveRoomSession,
    clearRoomSession,
    readRoomSession: () => session
  });
  return { store, controller, emit, saveRoomSession, clearRoomSession };
}

describe("screen controller", () => {
  it("handles initial credentials, full-state, then room state", () => {
    const { store, controller, saveRoomSession } = setup();
    controller.createRoom("Host", "fire");
    controller.applyServerEvent("room:credentials", credentials);
    expect(store.getState().localPlayerId).toBe("p1");
    controller.applyServerEvent("room:state", room());
    expect(saveRoomSession).toHaveBeenCalledWith({
      roomCode: "ABC234",
      reconnectToken: credentials.reconnectToken
    });
    expect(store.getState().screen).toBe("room");
  });

  it("reconnects with a saved token and requires reconnected plus full-state", () => {
    const { store, controller, emit } = setup({
      roomCode: "ABC234",
      reconnectToken: "a".repeat(20)
    });
    controller.onConnected();
    expect(emit).toHaveBeenCalledWith(
      "room:join",
      expect.objectContaining({ reconnectToken: "a".repeat(20) })
    );
    controller.applyServerEvent("room:state", room());
    expect(store.getState().screen).toBe("room");
    controller.applyServerEvent("room:reconnected", credentials);
    expect(store.getState().connection).toBe("connected");
  });

  it("restores saved identity preferences with the reconnect token", () => {
    const store = createAppStore({ connection: "connected" });
    const emit = vi.fn();
    const controller = new ScreenController(
      store,
      {
        emit,
        saveRoomSession: vi.fn(),
        clearRoomSession: vi.fn(),
        readRoomSession: () => ({
          roomCode: "ABC234",
          reconnectToken: "a".repeat(20)
        })
      },
      { displayName: "<b>Host</b>", element: "fire" }
    );
    controller.onConnected();
    expect(emit).toHaveBeenCalledWith("room:join", {
      protocolVersion: PROTOCOL_VERSION,
      roomCode: "ABC234",
      displayName: "<b>Host</b>",
      preferredElement: "fire",
      reconnectToken: "a".repeat(20)
    });
  });

  it("returns to lobby on ROOM_NOT_FOUND and clears credentials", () => {
    const { store, controller, clearRoomSession } = setup();
    store.setState({ screen: "room", room: room() });
    controller.applyServerEvent("protocol:error", {
      protocolVersion: 1,
      code: "ROOM_NOT_FOUND",
      message: "Room not found",
      retryable: false
    });
    expect(store.getState().screen).toBe("lobby");
    expect(clearRoomSession).toHaveBeenCalled();
  });

  it("keeps retryable errors in the current room", () => {
    const { store, controller } = setup();
    store.setState({ screen: "room", room: room() });
    controller.applyServerEvent("protocol:error", {
      protocolVersion: PROTOCOL_VERSION,
      code: "RATE_LIMITED",
      message: "Slow down",
      retryable: true
    });
    expect(store.getState()).toMatchObject({ screen: "room", error: { code: "RATE_LIMITED" } });
  });
});
