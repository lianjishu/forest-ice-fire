import type { AppState } from "../app/store";
import { readPreferences, savePreferences } from "../app/session";
import type { UiCommands, UiView } from "./types";

export function createLobbyView(root: HTMLElement, commands: UiCommands): UiView {
  const form = root.querySelector<HTMLFormElement>("#lobby-form")!;
  const name = root.querySelector<HTMLInputElement>("#display-name")!;
  const code = root.querySelector<HTMLInputElement>("#room-code")!;
  const create = root.querySelector<HTMLButtonElement>("#create-room")!;
  const join = root.querySelector<HTMLButtonElement>("#join-room")!;
  const preferences = readPreferences(localStorage);
  if (preferences) name.value = preferences.displayName;
  let selected = preferences?.element ?? "fire";
  let submitting = false;
  let connected = false;
  const refreshJoin = (): void => {
    join.disabled = submitting || !connected || !/^[A-Z0-9]{6}$/.test(code.value.trim());
  };
  code.addEventListener("input", refreshJoin);

  for (const radio of root.querySelectorAll<HTMLInputElement>("input[name=element]")) {
    radio.checked = radio.value === selected;
    radio.addEventListener("change", () => {
      if (!radio.checked) return;
      selected = radio.value as "fire" | "ice";
      savePreferences(localStorage, {
        displayName: name.value.trim() || "Player",
        element: selected
      });
    });
  }
  name.addEventListener("change", () => {
    savePreferences(localStorage, {
      displayName: name.value.trim() || "Player",
      element: selected
    });
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (submitting) return;
    const displayName = name.value.trim();
    const roomCode = code.value.trim().toUpperCase();
    if (!displayName || (event.submitter === join && !/^[A-Z0-9]{6}$/.test(roomCode))) return;
    submitting = true;
    if (event.submitter === join) commands.joinRoom(roomCode, displayName, selected);
    else commands.createRoom(displayName, selected);
  });

  return {
    update(state: AppState) {
      root.hidden = state.screen !== "lobby" || state.fatal;
      connected = state.connection === "connected";
      if (state.error) submitting = false;
      create.disabled = submitting || !connected;
      refreshJoin();
      if (state.room && !submitting) submitting = false;
    },
    dispose() {
      form.reset();
    }
  };
}
