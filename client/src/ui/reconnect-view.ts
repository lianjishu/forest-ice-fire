import type { AppState } from "../app/store";
import type { UiView } from "./types";

export function createReconnectView(root: HTMLElement): UiView {
  const countdown = root.querySelector<HTMLElement>("#reconnect-countdown")!;
  return {
    update(state: AppState) {
      root.hidden = state.connection !== "reconnecting" || state.fatal;
      const remaining = state.room?.reconnectCountdownMs;
      countdown.textContent =
        remaining === null || remaining === undefined
          ? "正在恢复连接，请稍候…"
          : `服务器保留席位 ${Math.ceil(remaining / 1000)} 秒`;
    },
    dispose() {}
  };
}
