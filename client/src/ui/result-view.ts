import type { AppState } from "../app/store";
import { deriveResultStats } from "./result-stats";
import type { UiCommands, UiView } from "./types";

const ELEMENT_LABELS = { fire: "火", ice: "冰" } as const;

export function createResultView(root: HTMLElement, commands: UiCommands): UiView {
  const text = root.querySelector<HTMLElement>("#result-summary")!;
  const rows = root.querySelector<HTMLElement>("#result-player-stats")!;
  const restart = root.querySelector<HTMLButtonElement>("#restart-button")!;
  root
    .querySelector<HTMLButtonElement>("#restart-button")!
    .addEventListener("click", commands.restart);
  root
    .querySelector<HTMLButtonElement>("#result-leave")!
    .addEventListener("click", commands.leaveRoom);
  return {
    update(state: AppState) {
      root.hidden = state.screen !== "result" || !state.result;
      const stats = deriveResultStats(state.room, state.result);
      restart.disabled = stats?.kind !== "completed";
      rows.replaceChildren();
      if (!stats) return;
      if (stats.kind === "aborted") {
        text.textContent = `本局结束 · ${stats.label}`;
        return;
      }
      text.textContent = `双人通关 · 总用时 ${(stats.elapsedTicks / 60).toFixed(1)} 秒`;
      for (const player of stats.rows) {
        const row = document.createElement("li");
        row.dataset.playerId = player.playerId;
        const name = document.createElement("span");
        name.textContent = `${player.displayName} · ${ELEMENT_LABELS[player.element]}`;
        const values = document.createElement("span");
        values.textContent = `宝石 ${player.collectedGems} · 死亡 ${player.totalDeaths}`;
        row.append(name, values);
        rows.append(row);
      }
    },
    dispose() {
      rows.replaceChildren();
    }
  };
}
