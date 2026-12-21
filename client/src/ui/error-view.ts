import type { AppState } from "../app/store";
import type { UiView } from "./types";

export function createErrorView(root: HTMLElement): UiView {
  const message = root.querySelector<HTMLElement>("#error-message")!;
  return {
    update(state: AppState) {
      // The notice sits in the lobby flow rather than inside the stage. It shows for any
      // protocol error on the lobby screen; on a fatal error the lobby itself is hidden but
      // the notice stays, because the stage is deliberately left visible in that case.
      root.hidden = !state.error || state.screen !== "lobby";
      if (state.error) message.textContent = state.error.message;
    },
    dispose() {}
  };
}
