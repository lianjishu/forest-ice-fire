import type { AppStore } from "../app/store";
import { createErrorView } from "./error-view";
import { createHudView } from "./hud-view";
import { createLobbyView } from "./lobby-view";
import { createPauseView } from "./pause-view";
import { createReconnectView } from "./reconnect-view";
import { createResultView } from "./result-view";
import { createRoomView } from "./room-view";
import type { UiCommands, UiView } from "./types";

export interface OverlayController {
  update(): void;
  dispose(): void;
}

export function createOverlayController(
  root: HTMLElement,
  store: AppStore,
  commands: UiCommands
): OverlayController {
  const views: UiView[] = [
    createLobbyView(root.querySelector<HTMLElement>("#lobby-view")!, commands),
    createRoomView(root.querySelector<HTMLElement>("#room-view")!, commands),
    createHudView(root.querySelector<HTMLElement>("#hud-view")!, commands),
    createPauseView(root.querySelector<HTMLElement>("#pause-view")!, commands),
    createReconnectView(root.querySelector<HTMLElement>("#reconnect-view")!),
    createErrorView(root.querySelector<HTMLElement>("#error-view")!),
    createResultView(root.querySelector<HTMLElement>("#result-view")!, commands)
  ];
  const status = root.querySelector<HTMLElement>("#connection-status")!;
  const countdown = root.querySelector<HTMLElement>("#countdown-view")!;
  const countdownText = countdown.querySelector<HTMLElement>("#countdown-value")!;
  const unsubscribe = store.subscribe(() => update());

  function update(): void {
    const state = store.getState();
    status.textContent = {
      connecting: "连接中",
      connected: "已连接",
      reconnecting: "重新连接中",
      disconnected: "已断开",
      fatal: "连接已停止"
    }[state.connection];
    status.dataset.connection = state.connection;
    countdown.hidden = state.screen !== "countdown" || state.fatal;
    countdownText.textContent =
      state.countdownTicks === null
        ? "准备"
        : `${Math.max(1, Math.ceil(state.countdownTicks / 60))}`;
    for (const view of views) view.update(state);
  }

  update();
  return { update, dispose: unsubscribe };
}
