import type { Element } from "@forest-ice-fire/shared";

export interface Preferences {
  displayName: string;
  element: Element;
}

export interface RoomSession {
  roomCode: string;
  reconnectToken: string;
}

export const PREFERENCES_KEY = "fif.preferences";
export const ROOM_SESSION_KEY = "fif.room-session";

function parseObject(value: string | null): Record<string, unknown> | null {
  if (!value) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    return parsed !== null && typeof parsed === "object"
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export function readPreferences(storage: Storage): Preferences | null {
  const value = parseObject(storage.getItem(PREFERENCES_KEY));
  if (
    typeof value?.displayName !== "string" ||
    value.displayName.trim().length === 0 ||
    value.displayName.length > 24 ||
    (value.element !== "fire" && value.element !== "ice")
  ) {
    return null;
  }
  return { displayName: value.displayName, element: value.element };
}

export function savePreferences(storage: Storage, preferences: Preferences): void {
  storage.setItem(
    PREFERENCES_KEY,
    JSON.stringify({ displayName: preferences.displayName.trim(), element: preferences.element })
  );
}

export function readRoomSession(storage: Storage): RoomSession | null {
  const value = parseObject(storage.getItem(ROOM_SESSION_KEY));
  if (
    typeof value?.roomCode !== "string" ||
    !/^[A-Z0-9]{6}$/.test(value.roomCode) ||
    typeof value.reconnectToken !== "string" ||
    value.reconnectToken.length < 16 ||
    value.reconnectToken.length > 256
  ) {
    return null;
  }
  return { roomCode: value.roomCode, reconnectToken: value.reconnectToken };
}

export function saveRoomSession(storage: Storage, session: RoomSession): void {
  storage.setItem(ROOM_SESSION_KEY, JSON.stringify(session));
}

export function clearRoomSession(storage: Storage): void {
  storage.removeItem(ROOM_SESSION_KEY);
}
