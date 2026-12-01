import type { AppState } from "../app/store";
import type { UiCommands, UiView } from "./types";

export function createHudView(root: HTMLElement, commands: UiCommands): UiView {
  const code = root.querySelector<HTMLElement>("#hud-room-code")!;
  const checkpoint = root.querySelector<HTMLElement>("#hud-checkpoint")!;
  const exit = root.querySelector<HTMLElement>("#hud-exit")!;
  const pause = root.querySelector<HTMLButtonElement>("#pause-button")!;
  pause.addEventListener("click", commands.togglePause);
  return {
    update(state: AppState) {
      root.hidden = state.screen !== "game" || state.fatal || state.connection !== "connected";
      code.textContent = state.room?.roomCode ?? "";
      checkpoint.textContent = state.snapshot?.activatedCheckpointIds.length
        ? `检查点 ${state.snapshot.activatedCheckpointIds.length} 已激活`
        : "检查点尚未激活";
      exit.textContent = `出口同步 ${state.snapshot?.exitHoldTicks.map((ticks) => `${ticks}/60`).join(" · ") ?? "—"}`;
      pause.disabled = state.snapshot?.phase !== "playing";
    },
    dispose() {}
  };
}
