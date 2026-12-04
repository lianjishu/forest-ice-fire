import { describe, expect, it } from "vitest";
import {
  clearRoomSession,
  readPreferences,
  readRoomSession,
  savePreferences,
  saveRoomSession
} from "./session";

function storage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    removeItem: (key) => values.delete(key),
    setItem: (key, value) => values.set(key, value)
  };
}

describe("tab session", () => {
  it("keeps preferences separate from room credentials", () => {
    const local = storage();
    const session = storage();
    savePreferences(local, { displayName: "Ada", element: "ice" });
    saveRoomSession(session, { roomCode: "ABC234", reconnectToken: "a".repeat(20) });
    expect(readPreferences(local)).toEqual({ displayName: "Ada", element: "ice" });
    expect(readRoomSession(session)).toEqual({
      roomCode: "ABC234",
      reconnectToken: "a".repeat(20)
    });
    clearRoomSession(session);
    expect(readRoomSession(session)).toBeNull();
    expect(readPreferences(local)?.displayName).toBe("Ada");
    expect(session.length).toBe(0);
  });

  it("ignores malformed JSON and invalid values", () => {
    const local = storage();
    const session = storage();
    local.setItem("fif.preferences", "broken");
    session.setItem("fif.room-session", JSON.stringify({ roomCode: "bad" }));
    expect(readPreferences(local)).toBeNull();
    expect(readRoomSession(session)).toBeNull();
  });
});
