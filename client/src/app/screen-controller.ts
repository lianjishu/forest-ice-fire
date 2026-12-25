import type {
  Character,
  ClientEventName,
  ClientEventPayloads,
  Element,
  GameEvent,
  MatchAborted,
  MatchCompleted,
  ProtocolError,
  RoomState,
  ServerEventName,
  ServerEventPayloads
} from "@forest-ice-fire/shared";
import { PROTOCOL_VERSION } from "@forest-ice-fire/shared";
import type { AppStore } from "./store";
import type { RoomSession } from "./session";

export interface ScreenCommands {
  emit<K extends ClientEventName>(event: K, payload: ClientEventPayloads[K]): void;
  readRoomSession(): RoomSession | null;
  saveRoomSession(session: RoomSession): void;
  clearRoomSession(): void;
  /** Persist the element the server actually assigned, so a later reconnect can match the seat. */
  savePreferences?(preferences: { displayName: string; element: Element }): void;
}

export class ScreenController {
  private pendingRoomCode: string | null = null;
  private pendingToken: string | null = null;
  private pendingPreferences: { displayName: string; element: Element } | null = null;
  /** True between emitting a fresh join and receiving the room state, so ELEMENT_TAKEN can retry. */
  private joining = false;
  private joinRetried = false;

  constructor(
    private readonly store: AppStore,
    private readonly commands: ScreenCommands,
    private readonly initialPreferences: { displayName: string; element: Element } | null = null
  ) {}

  createRoom(displayName: string, element: Element): void {
    this.joining = false;
    this.joinRetried = false;
    this.pendingPreferences = { displayName, element };
    this.pendingToken = null;
    this.commands.emit("room:create", {
      protocolVersion: PROTOCOL_VERSION,
      displayName,
      preferredElement: element
    });
  }

  joinRoom(roomCode: string, displayName: string, element: Element): void {
    this.joining = true;
    this.joinRetried = false;
    this.pendingPreferences = { displayName, element };
    this.pendingRoomCode = roomCode.toUpperCase();
    this.pendingToken = null;
    this.commands.emit("room:join", {
      protocolVersion: PROTOCOL_VERSION,
      roomCode: this.pendingRoomCode,
      displayName,
      preferredElement: element
    });
  }

  onConnected(): void {
    this.joining = false;
    this.joinRetried = false;
    const session = this.commands.readRoomSession();
    if (session) {
      this.pendingRoomCode = session.roomCode;
      this.pendingToken = session.reconnectToken;
      const preferences = this.pendingPreferences ?? this.initialPreferences;
      this.commands.emit("room:join", {
        protocolVersion: PROTOCOL_VERSION,
        roomCode: session.roomCode,
        displayName: preferences?.displayName ?? "Player",
        preferredElement: preferences?.element ?? "fire",
        reconnectToken: session.reconnectToken
      });
      return;
    }
    this.store.setState({ screen: "lobby", connection: "connected" });
  }

  leaveRoom(): void {
    this.joining = false;
    this.joinRetried = false;
    const state = this.store.getState();
    if (state.room)
      this.commands.emit("room:leave", {
        protocolVersion: PROTOCOL_VERSION,
        roomId: state.room.roomId
      });
    this.commands.clearRoomSession();
    this.pendingToken = null;
    this.pendingRoomCode = null;
    this.store.setState({
      screen: "lobby",
      room: null,
      snapshot: null,
      events: [],
      result: null,
      countdownTicks: null,
      nextLevelId: null,
      error: null
    });
  }

  selectCharacter(character: Character): void {
    const room = this.store.getState().room;
    if (room)
      this.commands.emit("room:select-character", {
        protocolVersion: PROTOCOL_VERSION,
        roomId: room.roomId,
        character
      });
  }

  setReady(ready: boolean): void {
    const room = this.store.getState().room;
    if (room)
      this.commands.emit("room:ready", {
        protocolVersion: PROTOCOL_VERSION,
        roomId: room.roomId,
        ready
      });
  }

  confirmRestart(): void {
    this.requestRestart(true);
  }

  cancelRestart(): void {
    this.requestRestart(false);
  }

  private requestRestart(confirm: boolean): void {
    const state = this.store.getState();
    if (
      state.connection !== "connected" ||
      !state.room ||
      !["playing", "paused", "completed"].includes(state.room.phase)
    ) {
      return;
    }
    this.commands.emit("match:restart-request", {
      protocolVersion: PROTOCOL_VERSION,
      roomId: state.room.roomId,
      confirm
    });
  }

  applyServerEvent<K extends ServerEventName>(event: K, payload: ServerEventPayloads[K]): void {
    switch (event) {
      case "room:credentials": {
        const credentials = payload as ServerEventPayloads["room:credentials"];
        this.pendingToken = credentials.reconnectToken;
        this.store.setState({ localPlayerId: credentials.playerId });
        break;
      }
      case "room:reconnected": {
        this.pendingToken = (payload as ServerEventPayloads["room:reconnected"]).reconnectToken;
        this.store.setState({ connection: "connected" });
        break;
      }
      case "room:state":
        this.applyRoomState(payload as ServerEventPayloads["room:state"]);
        break;
      case "match:started":
        this.store.setState({
          screen: "countdown",
          countdownTicks: (payload as ServerEventPayloads["match:started"]).countdownTicks,
          nextLevelId: null,
          error: null
        });
        break;
      case "match:level-cleared": {
        const cleared = payload as ServerEventPayloads["match:level-cleared"];
        const current = this.store.getState();
        this.store.setState({
          room: current.room ? { ...current.room, phase: "level-cleared" } : current.room,
          snapshot: current.snapshot
            ? { ...current.snapshot, phase: "level-cleared" }
            : current.snapshot,
          screen: "level-cleared",
          countdownTicks: null,
          nextLevelId: cleared.nextLevelId,
          error: null
        });
        break;
      }
      case "match:paused": {
        const paused = payload as ServerEventPayloads["match:paused"];
        const current = this.store.getState();
        this.store.setState({
          room: current.room ? { ...current.room, phase: "paused" } : current.room,
          snapshot: current.snapshot
            ? { ...current.snapshot, phase: "paused", pausedByPlayerId: paused.pausedByPlayerId }
            : current.snapshot,
          screen: "game"
        });
        break;
      }
      case "match:resumed": {
        const current = this.store.getState();
        this.store.setState({
          room: current.room ? { ...current.room, phase: "playing" } : current.room,
          snapshot: current.snapshot
            ? { ...current.snapshot, phase: "playing", pausedByPlayerId: null }
            : current.snapshot,
          screen: "game"
        });
        break;
      }
      case "game:snapshot":
        this.applySnapshot(payload as ServerEventPayloads["game:snapshot"]);
        break;
      case "game:full-state":
        this.applySnapshot(payload as ServerEventPayloads["game:full-state"]);
        break;
      case "game:event": {
        const state = this.store.getState();
        this.store.setState({ events: [...state.events, payload as GameEvent].slice(-128) });
        break;
      }
      case "match:completed":
        this.store.setState({
          result: payload as MatchCompleted,
          screen: "result",
          nextLevelId: null,
          error: null
        });
        break;
      case "match:aborted":
        this.store.setState({
          result: payload as MatchAborted,
          screen: "result",
          nextLevelId: null,
          error: null
        });
        break;
      case "protocol:error":
        this.applyError(payload as ProtocolError);
        break;
    }
  }

  private applyRoomState(room: RoomState): void {
    const state = this.store.getState();
    if (state.room && state.room.roomId !== room.roomId) {
      this.pendingToken = null;
      this.pendingRoomCode = null;
    }
    if (this.pendingToken && !this.pendingRoomCode) this.pendingRoomCode = room.roomCode;
    if (this.pendingToken && this.pendingRoomCode) {
      this.commands.saveRoomSession({
        roomCode: this.pendingRoomCode,
        reconnectToken: this.pendingToken
      });
    }
    const screen =
      state.screen === "lobby" || state.screen === "room"
        ? room.phase === "waiting" || room.phase === "ready"
          ? "room"
          : state.screen
        : state.screen;
    // The lobby no longer picks an element, so the server's assignment (host fire, guest the
    // other one) is what a reconnect must match. Remember it alongside the display name.
    const localId = state.localPlayerId;
    const localPlayer = localId
      ? room.players.find((player) => player.playerId === localId)
      : undefined;
    if (localPlayer) {
      if (this.pendingPreferences) this.pendingPreferences.element = localPlayer.element;
      this.commands.savePreferences?.({
        displayName: localPlayer.displayName,
        element: localPlayer.element
      });
    }
    this.joining = false;
    this.joinRetried = false;
    this.store.setState({
      room,
      connection: "connected",
      screen,
      error: null
    });
  }

  private applySnapshot(snapshot: ServerEventPayloads["game:snapshot"]): void {
    const state = this.store.getState();
    this.store.setState({
      room: state.room ? { ...state.room, phase: snapshot.phase } : state.room,
      snapshot,
      countdownTicks: snapshot.phase === "countdown" ? snapshot.countdownTicks : null,
      nextLevelId: snapshot.phase === "level-cleared" ? state.nextLevelId : null,
      screen:
        snapshot.phase === "playing" || snapshot.phase === "paused"
          ? "game"
          : snapshot.phase === "level-cleared"
            ? "level-cleared"
            : "countdown"
    });
  }

  private applyError(error: ProtocolError): void {
    // The lobby seeds every join with fire. If the host already holds fire, retry once with ice
    // instead of surfacing an error, since the player cannot choose an element up front any more.
    if (
      error.code === "ELEMENT_TAKEN" &&
      this.joining &&
      !this.joinRetried &&
      this.pendingRoomCode &&
      !this.store.getState().room
    ) {
      this.joinRetried = true;
      const next: Element = this.pendingPreferences?.element === "ice" ? "fire" : "ice";
      if (this.pendingPreferences) this.pendingPreferences.element = next;
      this.commands.emit("room:join", {
        protocolVersion: PROTOCOL_VERSION,
        roomCode: this.pendingRoomCode,
        displayName: this.pendingPreferences?.displayName ?? "Player",
        preferredElement: next
      });
      return;
    }
    if (error.code === "ROOM_NOT_FOUND" || error.code === "NOT_ROOM_MEMBER") {
      this.commands.clearRoomSession();
      this.store.setState({
        error,
        screen: "lobby",
        room: null,
        snapshot: null,
        localPlayerId: null,
        result: null,
        countdownTicks: null,
        nextLevelId: null
      });
    } else {
      this.store.setState({ error });
    }
  }
}
