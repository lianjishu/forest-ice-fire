import type { AppState } from "../app/store";
import type { UiCommands, UiView } from "./types";

export function createPauseView(root: HTMLElement, commands: UiCommands): UiView {
  const text = root.querySelector<HTMLElement>("#pause-reason")!;
  root
    .querySelector<HTMLButtonElement>("#resume-button")!
    .addEventListener("click", commands.togglePause);
  return {
    update(state: AppState) {
      root.hidden =
        state.snapshot?.phase !== "paused" || state.fatal || state.connection !== "connected";
      const player = state.room?.players.find(
        (candidate) => candidate.playerId === state.snapshot?.pausedByPlayerId
      );
      text.textContent = `${player?.displayName ?? "另一位玩家"} 暂停了比赛。任何一方都可以恢复。`;
    },
    dispose() {}
  };
}
