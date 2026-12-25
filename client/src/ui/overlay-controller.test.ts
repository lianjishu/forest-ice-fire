// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createAppStore } from "../app/store";
import { createTestRoom } from "../app/test-fixtures";
import { createOverlayController } from "./overlay-controller";
import type { UiCommands } from "./types";

const noop = vi.fn();
vi.mock("./lobby-motion", () => ({
  createLobbyMotion: () => ({
    selectElement: noop,
    pulseJoin: noop,
    pulseButton: noop,
    pause: noop,
    resume: noop,
    dispose: noop
  })
}));
const commands: UiCommands = {
  createRoom: noop,
  joinRoom: noop,
  selectCharacter: noop,
  setReady: noop,
  leaveRoom: noop,
  togglePause: noop,
  restart: noop,
  confirmRestart: noop,
  cancelRestart: noop
};

beforeEach(() => {
  document.body.innerHTML = `
    <main class="app-shell">
      <div id="connection-status"></div>
      <section id="lobby-view"><form id="lobby-form">
        <input id="display-name" /><input id="room-code" />
        <button id="create-room"></button><button id="join-room"></button>
      </form></section>
      <div class="loader"></div>
      <section class="stage-wrap">
        <section id="room-view"><strong id="room-code-display"></strong>
          <article id="seat-0"><span data-name></span><span data-element></span><small data-role></small><small data-stats></small></article>
          <article id="seat-1"><span data-name></span><span data-element></span><small data-role></small><small data-stats></small></article>
          <button id="ready-button"></button><button id="leave-button"></button>
          <p id="hero-prompt"></p>
        </section>
        <section id="hud-view"><strong id="hud-room-code"></strong><span id="hud-checkpoint"></span>
          <span id="hud-exit"></span><div id="hud-players"></div><button id="pause-button"></button>
        </section>
        <div id="countdown-view"><span class="eyebrow"></span><strong id="countdown-value"></strong><p></p></div>
        <section id="pause-view"><p id="pause-reason"></p><button id="resume-button"></button></section>
        <section id="reconnect-view"><p id="reconnect-countdown"></p></section>
        <section id="result-view"><h2 id="result-title"></h2><p id="result-summary"></p>
          <ul id="result-player-stats"></ul><button id="restart-button"></button><button id="result-leave"></button>
        </section>
      </section>
      <section id="error-view"><p id="error-message"></p></section>
    </main>`;
  localStorage.clear();
});

describe("overlay stage visibility", () => {
  it("shows the stage in a room and hides all room UI on countdown", () => {
    const refresh = vi.fn();
    const store = createAppStore({ connection: "connected", screen: "lobby" });
    createOverlayController(document.querySelector("main")!, store, commands, {
      onStageVisibilityChange: refresh
    });
    const stage = document.querySelector<HTMLElement>(".stage-wrap")!;
    const roomView = document.querySelector<HTMLElement>("#room-view")!;
    expect(stage.hidden).toBe(true);
    // Initialization establishes the hidden state; only these two transitions are notifications.
    refresh.mockClear();
    store.setState({ screen: "room", room: createTestRoom() });
    expect(stage.hidden).toBe(false);
    expect(roomView.hidden).toBe(false);
    expect(document.querySelector<HTMLElement>("#hud-view")!.hidden).toBe(true);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenLastCalledWith(true);
    store.setState({ screen: "countdown" });
    expect(stage.hidden).toBe(false);
    expect(roomView.hidden).toBe(true);
    expect(refresh).toHaveBeenCalledTimes(1);
    store.setState({ screen: "game" });
    expect(stage.hidden).toBe(false);
    expect(roomView.hidden).toBe(true);
    store.setState({ screen: "result" });
    expect(stage.hidden).toBe(false);
    expect(roomView.hidden).toBe(true);
    expect(refresh).toHaveBeenCalledTimes(1);
    store.setState({ screen: "lobby", room: null });
    expect(stage.hidden).toBe(true);
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(refresh).toHaveBeenLastCalledWith(false);
    store.setState({ screen: "lobby" });
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("enables create and join after returning from a room", () => {
    const store = createAppStore({ connection: "connected", screen: "lobby" });
    createOverlayController(document.querySelector("main")!, store, commands);
    document.querySelector<HTMLInputElement>("#display-name")!.value = "Host";
    document.querySelector<HTMLInputElement>("#room-code")!.value = "ABC234";
    document.querySelector<HTMLInputElement>("#room-code")!.dispatchEvent(new Event("input"));
    document.querySelector<HTMLButtonElement>("#create-room")!.click();
    store.setState({ screen: "room", room: createTestRoom() });
    store.setState({ screen: "lobby", room: null });
    expect(document.querySelector<HTMLButtonElement>("#create-room")!.disabled).toBe(false);
    expect(document.querySelector<HTMLButtonElement>("#join-room")!.disabled).toBe(false);
  });

  it("does not restore focus to a control hidden by a hidden ancestor", () => {
    const rects = vi.spyOn(HTMLElement.prototype, "getClientRects").mockImplementation(function (
      this: HTMLElement
    ) {
      if (this.hidden) return [] as unknown as DOMRectList;
      let parent = this.parentElement;
      while (parent) {
        if (parent.hidden) return [] as unknown as DOMRectList;
        parent = parent.parentElement;
      }
      return [new DOMRect()] as unknown as DOMRectList;
    });
    const store = createAppStore({ connection: "connected", screen: "lobby" });
    createOverlayController(document.querySelector("main")!, store, commands);
    const pauseButton = document.querySelector<HTMLButtonElement>("#pause-button")!;
    const snapshot = {
      protocolVersion: 1,
      roomId: "room",
      runId: "run",
      levelAttemptId: "attempt",
      levelId: "forest-01",
      levelHash: "0123456789abcdef",
      serverTick: 1,
      phase: "playing",
      countdownTicks: 0,
      players: [
        {
          playerId: "p1",
          x: 0,
          y: 0,
          vx: 0,
          vy: 0,
          facing: 1,
          grounded: true,
          alive: true,
          deaths: 0,
          invulnerableTicks: 0,
          ackInputSeq: 0,
          connectionEpoch: 1
        }
      ],
      collectedGemIds: [],
      activatedCheckpointIds: [],
      exitHoldTicks: [0, 0],
      lastEventSeq: 0,
      pausedByPlayerId: null
    };

    store.setState({ screen: "game", room: createTestRoom(), snapshot: snapshot as never });
    pauseButton.focus();
    expect(document.activeElement).toBe(pauseButton);

    // Opening the result overlay remembers the focused HUD pause button; returning to a room hides
    // the whole HUD, so that remembered control must not be refocused.
    store.setState({
      screen: "result",
      result: { elapsedTicks: 60, collectedGems: [0], totalDeaths: [0] } as never
    });
    store.setState({ screen: "room", room: createTestRoom() });

    const active = document.activeElement as HTMLElement;
    expect(active).not.toBe(pauseButton);
    expect(active.getClientRects().length).toBeGreaterThan(0);
    rects.mockRestore();
  });

  it("re-enables room creation after a failed join", () => {
    const store = createAppStore({ connection: "connected", screen: "lobby" });
    createOverlayController(document.querySelector("main")!, store, commands);
    document.querySelector<HTMLInputElement>("#display-name")!.value = "Guest";
    document.querySelector<HTMLInputElement>("#room-code")!.value = "ABC234";
    document.querySelector<HTMLInputElement>("#room-code")!.dispatchEvent(new Event("input"));
    document.querySelector<HTMLButtonElement>("#join-room")!.click();
    store.setState({
      error: {
        protocolVersion: 2,
        code: "ROOM_NOT_FOUND",
        message: "Room not found",
        retryable: true
      }
    });
    expect(document.querySelector<HTMLButtonElement>("#create-room")!.disabled).toBe(false);
  });
});
