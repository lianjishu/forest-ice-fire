import type { Character } from "@forest-ice-fire/shared";
import type { AppState } from "../app/store";
import { createCharacterPreviews } from "./character-preview";
import {
  characterLabelFor,
  deriveCharacterCards,
  isCharacter,
  isSelectionPhase,
  resolveCharacter
} from "./character-selection";
import type { UiCommands, UiView } from "./types";

export function createRoomView(root: HTMLElement, commands: UiCommands): UiView {
  const code = root.querySelector<HTMLElement>("#room-code-display")!;
  const seats = [
    root.querySelector<HTMLElement>("#seat-0")!,
    root.querySelector<HTMLElement>("#seat-1")!
  ];
  const ready = root.querySelector<HTMLButtonElement>("#ready-button")!;
  const leave = root.querySelector<HTMLButtonElement>("#leave-button")!;
  const heroPrompt = root.querySelector<HTMLElement>("#hero-prompt");
  const previews = createCharacterPreviews(root);

  const cardElements = new Map<Character, HTMLButtonElement>();
  for (const card of Array.from(root.querySelectorAll<HTMLButtonElement>(".character-card"))) {
    const character = card.dataset.character;
    if (isCharacter(character)) cardElements.set(character, card);
  }
  const cardListeners: Array<{ element: HTMLButtonElement; listener: () => void }> = [];
  for (const [character, element] of cardElements) {
    const listener = () => commands.selectCharacter(character);
    element.addEventListener("click", listener);
    cardListeners.push({ element, listener });
  }

  const onReady = () => commands.setReady(ready.dataset.next !== "false");
  const onLeave = () => commands.leaveRoom();
  ready.addEventListener("click", onReady);
  leave.addEventListener("click", onLeave);

  // Click the room code to copy it, with a short "已复制" confirmation. Falls back to a
  // hidden textarea selection on browsers that block the async clipboard API (e.g. plain http).
  let currentCode = "";
  let copyResetTimer: number | undefined;
  const copyCode = async () => {
    if (!currentCode) return;
    let copied = false;
    try {
      await navigator.clipboard.writeText(currentCode);
      copied = true;
    } catch {
      try {
        const helper = document.createElement("textarea");
        helper.value = currentCode;
        helper.setAttribute("readonly", "");
        helper.style.position = "fixed";
        helper.style.opacity = "0";
        document.body.appendChild(helper);
        helper.select();
        copied = document.execCommand("copy");
        document.body.removeChild(helper);
      } catch {
        copied = false;
      }
    }
    if (!copied) return;
    code.dataset.copied = "true";
    if (copyResetTimer) window.clearTimeout(copyResetTimer);
    copyResetTimer = window.setTimeout(() => {
      delete code.dataset.copied;
      copyResetTimer = undefined;
    }, 1400);
  };
  const onCodeClick = () => {
    void copyCode();
  };
  const onCodeKey = (event: KeyboardEvent) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      void copyCode();
    }
  };
  code.addEventListener("click", onCodeClick);
  code.addEventListener("keydown", onCodeKey);

  return {
    update(state: AppState) {
      const room = state.room;
      const visible = Boolean(room) && state.screen !== "result" && !state.fatal;
      root.hidden = !visible;
      // The live card previews only matter while choosing in the room. They keep animating
      // six canvases at 60 fps, so pause them once the match starts (the room strip stays
      // visible during play for context).
      if (Boolean(room) && state.screen === "room" && !state.fatal) previews.start();
      else previews.stop();
      if (!room) return;

      currentCode = room.roomCode;
      code.textContent = room.roomCode;
      room.players.forEach((player, index) => {
        const seat = seats[index];
        if (!seat) return;
        seat.dataset.element = player.element;
        seat.dataset.character = resolveCharacter(player);
        seat.querySelector("[data-name]")!.textContent = player.displayName;
        seat.querySelector("[data-element]")!.textContent = characterLabelFor(player);
        seat.querySelector("[data-role]")!.textContent =
          `${player.playerId === room.hostPlayerId ? "主机 · " : ""}${player.ready ? "已准备" : "未准备"} · ${player.connectionState === "connected" ? "在线" : "重连中"}`;
        const snapshotPlayer = state.snapshot?.players.find(
          (candidate) => candidate.playerId === player.playerId
        );
        seat.querySelector("[data-stats]")!.textContent = snapshotPlayer
          ? `宝石 ${state.snapshot?.collectedGemIds.filter((id) => id.includes(player.element)).length ?? 0} · 死亡 ${snapshotPlayer.deaths}`
          : "";
      });
      for (let index = room.players.length; index < seats.length; index += 1) {
        const seat = seats[index]!;
        seat.removeAttribute("data-element");
        seat.removeAttribute("data-character");
        seat.querySelector("[data-name]")!.textContent = "等待另一位冒险者";
        seat.querySelector("[data-element]")!.textContent = "—";
        seat.querySelector("[data-role]")!.textContent = "席位空闲";
        seat.querySelector("[data-stats]")!.textContent = "";
      }

      for (const view of deriveCharacterCards(room, state.localPlayerId, state.connection)) {
        const card = cardElements.get(view.character);
        if (!card) continue;
        card.setAttribute("aria-pressed", String(view.selected));
        card.dataset.opponent = String(view.opponent);
        card.disabled = view.disabled;
        const status = card.querySelector<HTMLElement>(".character-status");
        if (status) status.textContent = view.status;
      }

      const local = room.players.find((player) => player.playerId === state.localPlayerId);
      if (local) {
        ready.textContent = local.ready ? "取消准备" : "准备";
        ready.dataset.next = String(!local.ready);
      }
      ready.disabled = state.connection !== "connected" || !local || !isSelectionPhase(room.phase);
      // The "请选择你的英雄！" prompt only makes sense while choosing; hide it once locked/ready.
      if (heroPrompt) heroPrompt.hidden = !isSelectionPhase(room.phase) || Boolean(local?.ready);
    },
    dispose() {
      previews.dispose();
      for (const { element, listener } of cardListeners) {
        element.removeEventListener("click", listener);
      }
      ready.removeEventListener("click", onReady);
      leave.removeEventListener("click", onLeave);
      code.removeEventListener("click", onCodeClick);
      code.removeEventListener("keydown", onCodeKey);
      if (copyResetTimer) window.clearTimeout(copyResetTimer);
    }
  };
}
