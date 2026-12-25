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

export interface OverlayControllerOptions {
  /** Notify Phaser to recompute its FIT scale after the shared stage becomes visible. */
  onStageVisibilityChange?(visible: boolean): void;
}

export function createOverlayController(
  root: HTMLElement,
  store: AppStore,
  commands: UiCommands,
  options: OverlayControllerOptions = {}
): OverlayController {
  const stage = root.querySelector<HTMLElement>(".stage-wrap")!;
  let stageHidden: boolean | null = null;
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
  const countdownEyebrow = countdown.querySelector<HTMLElement>(".eyebrow")!;
  const countdownHint = countdown.querySelector<HTMLElement>("p")!;
  const pause = root.querySelector<HTMLElement>("#pause-view")!;
  const result = root.querySelector<HTMLElement>("#result-view")!;
  const reconnect = root.querySelector<HTMLElement>("#reconnect-view")!;
  const pauseButton = root.querySelector<HTMLButtonElement>("#pause-button")!;
  countdown.setAttribute("aria-live", "polite");
  let visibleOverlay: HTMLElement | null = null;
  let returnFocus: HTMLElement | null = null;

  function focusableElements(overlay: HTMLElement): HTMLElement[] {
    return Array.from(
      overlay.querySelectorAll<HTMLElement>(
        'button:not(:disabled), a[href], input:not(:disabled), [tabindex]:not([tabindex="-1"])'
      )
    ).filter((element) => !element.hidden && element.getClientRects().length > 0);
  }

  function onKeyDown(event: KeyboardEvent): void {
    if (event.key !== "Tab" || (visibleOverlay !== pause && visibleOverlay !== result)) return;
    const focusable = focusableElements(visibleOverlay);
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (!first || !last) {
      event.preventDefault();
      visibleOverlay.focus();
      return;
    }
    if (!visibleOverlay.contains(document.activeElement)) {
      event.preventDefault();
      first.focus();
    } else if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function isVisible(element: HTMLElement): boolean {
    return element.isConnected && element.getClientRects().length > 0;
  }

  /** Fall back to a visible stage/canvas/HUD control when the remembered element is now hidden. */
  function focusVisibleFallback(): void {
    const candidates: (HTMLElement | null)[] = [
      pauseButton,
      root.querySelector<HTMLElement>("#hud-view"),
      root.querySelector<HTMLElement>("#room-view"),
      stage,
      root.querySelector<HTMLElement>("canvas")
    ];
    for (const candidate of candidates) {
      if (!candidate || !candidate.isConnected) continue;
      const target = focusableElements(candidate)[0] ?? candidate;
      if (isVisible(target)) {
        target.focus();
        return;
      }
    }
  }

  function updateFocus(): void {
    const next = [pause, result, reconnect, countdown].find((overlay) => !overlay.hidden) ?? null;
    if (next === visibleOverlay) return;
    if (!visibleOverlay && next) {
      returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }
    if (next === pause) returnFocus = pauseButton;
    visibleOverlay = next;
    if (next) {
      const target = focusableElements(next)[0] ?? next;
      target.focus();
    } else if (returnFocus) {
      // Focus only a genuinely visible element; a checked "hidden" attribute misses a visible
      // control hiding under a hidden ancestor (e.g. a HUD/room button after screen changes).
      if (isVisible(returnFocus)) returnFocus.focus();
      else focusVisibleFallback();
      returnFocus = null;
    }
  }

  document.addEventListener("keydown", onKeyDown);
  const unsubscribe = store.subscribe(() => update());

  function update(): void {
    const state = store.getState();
    const nextStageHidden = state.screen === "lobby" && !state.fatal;
    if (stageHidden !== nextStageHidden) {
      stage.hidden = nextStageHidden;
      stageHidden = nextStageHidden;
      options.onStageVisibilityChange?.(!nextStageHidden);
    }
    status.textContent = {
      connecting: "连接中",
      connected: "已连接",
      reconnecting: "重新连接中",
      disconnected: "已断开",
      fatal: "连接已停止"
    }[state.connection];
    status.dataset.connection = state.connection;
    const levelCleared = state.screen === "level-cleared";
    countdown.hidden = (state.screen !== "countdown" && !levelCleared) || state.fatal;
    countdown.className = levelCleared ? "stage-overlay panel-overlay" : "stage-overlay countdown";
    countdownEyebrow.textContent = levelCleared ? "LEVEL CLEARED" : "MATCH STARTING";
    countdownText.textContent = levelCleared
      ? "关卡完成"
      : state.countdownTicks === null
        ? "准备"
        : `${Math.max(1, Math.ceil(state.countdownTicks / 60))}`;
    countdownHint.textContent = levelCleared ? "即将进入下一关" : "准备与同伴一起前进";
    for (const view of views) view.update(state);
    updateFocus();
  }

  update();
  return {
    update,
    dispose() {
      unsubscribe();
      document.removeEventListener("keydown", onKeyDown);
    }
  };
}
