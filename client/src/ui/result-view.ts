import type { AppState } from "../app/store";
import type { UiCommands, UiView } from "./types";

export function createResultView(root: HTMLElement, commands: UiCommands): UiView {
  const text = root.querySelector<HTMLElement>("#result-summary")!;
  root
    .querySelector<HTMLButtonElement>("#restart-button")!
    .addEventListener("click", commands.restart);
  root
    .querySelector<HTMLButtonElement>("#result-leave")!
    .addEventListener("click", commands.leaveRoom);
  return {
    update(state: AppState) {
      root.hidden = state.screen !== "result" || !state.result;
      const result = state.result;
      if (!result) return;
      text.textContent =
        "elapsedTicks" in result
          ? `双人通关 · 用时 ${(result.elapsedTicks / 60).toFixed(1)} 秒 · 总死亡 ${result.totalDeaths.reduce((sum, value) => sum + value, 0)}`
          : `本局结束 · ${{ "player-left": "有玩家离开", "opponent-timeout": "同伴连接超时", "server-shutdown": "服务器关闭" }[result.reason]}`;
    },
    dispose() {}
  };
}
