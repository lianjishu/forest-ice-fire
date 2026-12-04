import type { AppState } from "../app/store";
import type { UiCommands, UiView } from "./types";

export function createRoomView(root: HTMLElement, commands: UiCommands): UiView {
  const code = root.querySelector<HTMLElement>("#room-code-display")!;
  const seats = [
    root.querySelector<HTMLElement>("#seat-0")!,
    root.querySelector<HTMLElement>("#seat-1")!
  ];
  const fire = root.querySelector<HTMLButtonElement>("#select-fire")!;
  const ice = root.querySelector<HTMLButtonElement>("#select-ice")!;
  const ready = root.querySelector<HTMLButtonElement>("#ready-button")!;
  const leave = root.querySelector<HTMLButtonElement>("#leave-button")!;
  fire.addEventListener("click", () => commands.selectElement("fire"));
  ice.addEventListener("click", () => commands.selectElement("ice"));
  ready.addEventListener("click", () => commands.setReady(ready.dataset.next !== "false"));
  leave.addEventListener("click", commands.leaveRoom);

  return {
    update(state: AppState) {
      const room = state.room;
      root.hidden = !room || state.screen === "result" || state.fatal;
      if (!room) return;
      code.textContent = room.roomCode;
      room.players.forEach((player, index) => {
        const seat = seats[index];
        if (!seat) return;
        seat.dataset.element = player.element;
        seat.querySelector("[data-name]")!.textContent = player.displayName;
        seat.querySelector("[data-element]")!.textContent = player.element === "fire" ? "火" : "冰";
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
        seat.querySelector("[data-name]")!.textContent = "等待另一位冒险者";
        seat.querySelector("[data-element]")!.textContent = "—";
        seat.querySelector("[data-role]")!.textContent = "席位空闲";
      }
      const local = room.players.find((player) => player.playerId === state.localPlayerId);
      if (local) {
        fire.setAttribute("aria-pressed", String(local.element === "fire"));
        ice.setAttribute("aria-pressed", String(local.element === "ice"));
        ready.textContent = local.ready ? "取消准备" : "准备";
        ready.dataset.next = String(!local.ready);
      }
      const disabled =
        state.connection !== "connected" || room.phase === "playing" || room.phase === "countdown";
      fire.disabled = disabled || local?.element === "fire";
      ice.disabled = disabled || local?.element === "ice";
      ready.disabled = disabled;
    },
    dispose() {}
  };
}
