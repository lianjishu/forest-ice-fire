import type { AppState } from "../app/store";
import { deriveHudPlayerStats, type HudPlayerStats } from "./hud-stats";
import type { UiCommands, UiView } from "./types";

const ELEMENT_LABELS = { fire: "火", ice: "冰" } as const;

function renderPlayerStats(row: HTMLElement, stats: HudPlayerStats): void {
  row.dataset.element = stats.element;
  row.querySelector(".hud-player-name")!.textContent = stats.displayName;
  row.querySelector(".hud-player-element")!.textContent = ELEMENT_LABELS[stats.element];
  row.querySelector(".hud-player-gems")!.textContent = `宝石 ${stats.collected}/${stats.total}`;
  row.querySelector(".hud-player-deaths")!.textContent = `死亡 ${stats.deaths}`;
  row.setAttribute(
    "aria-label",
    `${stats.displayName}，${ELEMENT_LABELS[stats.element]}，宝石 ${stats.collected}/${stats.total}，死亡 ${stats.deaths}`
  );
}

function createPlayerRow(): HTMLElement {
  const row = document.createElement("div");
  row.className = "hud-player";
  const name = document.createElement("span");
  name.className = "hud-player-name";
  const element = document.createElement("span");
  element.className = "hud-player-element";
  const gems = document.createElement("span");
  gems.className = "hud-player-stats hud-player-gems";
  const deaths = document.createElement("span");
  deaths.className = "hud-player-stats hud-player-deaths";
  row.append(name, element, gems, deaths);
  return row;
}

export function createHudView(root: HTMLElement, commands: UiCommands): UiView {
  const code = root.querySelector<HTMLElement>("#hud-room-code")!;
  const checkpoint = root.querySelector<HTMLElement>("#hud-checkpoint")!;
  const exit = root.querySelector<HTMLElement>("#hud-exit")!;
  const players = root.querySelector<HTMLElement>("#hud-players")!;
  const pause = root.querySelector<HTMLButtonElement>("#pause-button")!;
  const playerRows: HTMLElement[] = [];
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
      const stats = deriveHudPlayerStats(state.room, state.snapshot);
      while (playerRows.length > stats.length) playerRows.pop()!.remove();
      while (playerRows.length < stats.length) {
        const row = createPlayerRow();
        playerRows.push(row);
        players.append(row);
      }
      playerRows.forEach((row, index) => {
        row.dataset.playerId = stats[index]!.playerId;
        renderPlayerStats(row, stats[index]!);
      });
    },
    dispose() {
      players.replaceChildren();
    }
  };
}
