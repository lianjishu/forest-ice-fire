import type { AppState } from "../app/store";
import { readPreferences, savePreferences } from "../app/session";
import { createLobbyMotion } from "./lobby-motion";
import type { UiCommands, UiView } from "./types";

const ROOM_CODE_PATTERN = /^[A-Z0-9]{6}$/;

export interface LobbyViewOptions {
  /**
   * Called whenever `.stage-wrap` is shown or hidden. The Phaser `Scale.FIT` canvas has to
   * recompute its size once the frame is visible again, and `ui/` must not import Phaser.
   */
  onStageVisibilityChange?(visible: boolean): void;
}

export function createLobbyView(
  root: HTMLElement,
  commands: UiCommands,
  options: LobbyViewOptions = {}
): UiView {
  const form = root.querySelector<HTMLFormElement>("#lobby-form")!;
  const name = root.querySelector<HTMLInputElement>("#display-name")!;
  const code = root.querySelector<HTMLInputElement>("#room-code")!;
  const create = root.querySelector<HTMLButtonElement>("#create-room")!;
  const join = root.querySelector<HTMLButtonElement>("#join-room")!;
  // `.stage-wrap` and `.loader` live outside `#lobby-view`, so they are selected from the
  // document rather than from `root`.
  const stage = document.querySelector<HTMLElement>(".stage-wrap");
  const loader = document.querySelector<HTMLElement>(".loader");
  const preferences = readPreferences(localStorage);
  if (preferences) name.value = preferences.displayName;
  let selected = preferences?.element ?? "fire";
  let submitting = false;
  let connected = false;
  let visible = true;
  let stageHidden: boolean | null = null;

  const motion = createLobbyMotion();

  const refreshJoin = (): void => {
    join.disabled = submitting || !connected || !ROOM_CODE_PATTERN.test(code.value.trim());
  };
  const onCodeInput = (): void => {
    // Room codes are uppercase alphanumeric; strip anything else as it is typed.
    const wasValid = ROOM_CODE_PATTERN.test(code.value);
    code.value = code.value
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "")
      .slice(0, 6);
    refreshJoin();
    if (!wasValid && ROOM_CODE_PATTERN.test(code.value)) motion.pulseJoin(join);
  };
  code.addEventListener("input", onCodeInput);

  const radios = Array.from(root.querySelectorAll<HTMLInputElement>("input[name=element]"));
  const onRadioChange = (event: Event): void => {
    const radio = event.currentTarget as HTMLInputElement;
    if (!radio.checked) return;
    selected = radio.value as "fire" | "ice";
    motion.selectElement(selected);
    savePreferences(localStorage, {
      displayName: name.value.trim() || "Player",
      element: selected
    });
  };
  for (const radio of radios) {
    radio.checked = radio.value === selected;
    radio.addEventListener("change", onRadioChange);
  }
  motion.selectElement(selected);

  const onNameChange = (): void => {
    savePreferences(localStorage, {
      displayName: name.value.trim() || "Player",
      element: selected
    });
  };
  name.addEventListener("change", onNameChange);
  const onSubmit = (event: SubmitEvent): void => {
    event.preventDefault();
    if (submitting) return;
    const displayName = name.value.trim();
    const roomCode = code.value.trim().toUpperCase();
    if (!displayName || (event.submitter === join && !ROOM_CODE_PATTERN.test(roomCode))) return;
    submitting = true;
    if (event.submitter === join) commands.joinRoom(roomCode, displayName, selected);
    else commands.createRoom(displayName, selected);
  };
  form.addEventListener("submit", onSubmit);

  const onPointerDown = (event: Event): void => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    const button = target.closest<HTMLElement>(".button");
    if (button && root.contains(button)) motion.pulseButton(button);
  };
  root.addEventListener("pointerdown", onPointerDown);

  return {
    update(state: AppState) {
      root.hidden = state.screen !== "lobby" || state.fatal;
      // The loading panel belongs to the homepage, so it follows the lobby's visibility.
      if (loader) loader.hidden = root.hidden;
      // The stage is hidden while the lobby shows. A fatal error keeps it visible so the
      // blocking notice still has a surface to render on.
      const hideStage = state.screen === "lobby" && !state.fatal;
      if (stage && stageHidden !== hideStage) {
        stage.hidden = hideStage;
        stageHidden = hideStage;
        options.onStageVisibilityChange?.(!hideStage);
      }
      const nextVisible = !root.hidden;
      if (nextVisible !== visible) {
        visible = nextVisible;
        if (visible) motion.resume();
        else motion.pause();
      }
      connected = state.connection === "connected";
      if (state.error) submitting = false;
      create.disabled = submitting || !connected;
      refreshJoin();
      if (state.room && !submitting) submitting = false;
    },
    dispose() {
      code.removeEventListener("input", onCodeInput);
      for (const radio of radios) radio.removeEventListener("change", onRadioChange);
      name.removeEventListener("change", onNameChange);
      form.removeEventListener("submit", onSubmit);
      root.removeEventListener("pointerdown", onPointerDown);
      motion.dispose();
      form.reset();
    }
  };
}
