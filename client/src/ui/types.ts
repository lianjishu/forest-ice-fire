import type { Character, Element } from "@forest-ice-fire/shared";

export interface UiCommands {
  createRoom(displayName: string, element: Element): void;
  joinRoom(roomCode: string, displayName: string, element: Element): void;
  selectCharacter(character: Character): void;
  setReady(ready: boolean): void;
  leaveRoom(): void;
  togglePause(): void;
  restart(): void;
  confirmRestart(): void;
  cancelRestart(): void;
}

export interface UiView {
  update(state: import("../app/store").AppState): void;
  dispose(): void;
}
