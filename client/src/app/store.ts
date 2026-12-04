import type {
  GameEvent,
  GameSnapshot,
  MatchAborted,
  MatchCompleted,
  ProtocolError,
  RoomState
} from "@forest-ice-fire/shared";

export type ConnectionState =
  "connecting" | "connected" | "reconnecting" | "disconnected" | "fatal";
export type ScreenState = "lobby" | "room" | "countdown" | "level-cleared" | "game" | "result";

export interface AppState {
  connection: ConnectionState;
  screen: ScreenState;
  room: RoomState | null;
  localPlayerId: string | null;
  snapshot: GameSnapshot | null;
  events: readonly GameEvent[];
  result: MatchCompleted | MatchAborted | null;
  countdownTicks: number | null;
  nextLevelId: string | null;
  error: ProtocolError | null;
  fatal: boolean;
}

export interface AppStore {
  getState(): Readonly<AppState>;
  setState(patch: Partial<AppState>): void;
  subscribe(listener: () => void): () => void;
}

export function createAppStore(initial: Partial<AppState> = {}): AppStore {
  let state: AppState = {
    connection: "connecting",
    screen: "lobby",
    room: null,
    localPlayerId: null,
    snapshot: null,
    events: [],
    result: null,
    countdownTicks: null,
    nextLevelId: null,
    error: null,
    fatal: false,
    ...initial
  };
  const listeners = new Set<() => void>();
  return {
    getState: () => state,
    setState(patch) {
      if (
        patch.room &&
        state.room?.roomId === patch.room.roomId &&
        patch.room.revision < state.room.revision
      ) {
        return;
      }
      state = { ...state, ...patch };
      for (const listener of listeners) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }
  };
}
