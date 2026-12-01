import type { AppState } from "../app/store";
import type { UiView } from "./types";

export function createErrorView(root: HTMLElement): UiView {
  const message = root.querySelector<HTMLElement>("#error-message")!;
  return {
    update(state: AppState) {
      root.hidden = !state.error || state.screen !== "lobby";
      if (state.error) message.textContent = state.error.message;
    },
    dispose() {}
  };
}
