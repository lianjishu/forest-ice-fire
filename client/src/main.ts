import Phaser from "phaser";
import "./style.css";
import { io } from "socket.io-client";
import { PROTOCOL_VERSION, type Character } from "@forest-ice-fire/shared";
import { createAppStore, type ScreenState } from "./app/store";
import {
  clearRoomSession,
  readPreferences,
  readRoomSession,
  savePreferences,
  saveRoomSession
} from "./app/session";
import { ScreenController } from "./app/screen-controller";
import { createRuntime } from "./app/runtime";
import { createTypedConnection } from "./net/connection";
import { createInputSender } from "./input/sender";
import { createActionSampler } from "./input/sampler";
import { PredictionController } from "./net/prediction";
import { createOverlayController } from "./ui/overlay-controller";
import { LobbyScene } from "./view/lobby-scene";
import { RoomPreviewScene } from "./view/room-preview-scene";
import { GameplayScene } from "./view/gameplay-scene";

declare global {
  interface Window {
    game?: Phaser.Game;
  }
}

const serverUrl = import.meta.env.VITE_SERVER_URL ?? "http://127.0.0.1:3000";
const root = document.querySelector<HTMLElement>(".app-shell");
if (!root) throw new Error("Missing application shell");

const store = createAppStore();
const sampler = createActionSampler(window);
const preferences = readPreferences(localStorage);
const sender = createInputSender({
  roomId: "",
  playerId: "",
  emit: (input) => connection.emit("player:input", input)
});
const screenController = new ScreenController(
  store,
  {
    emit: (event, payload) => connection.emit(event, payload),
    readRoomSession: () => readRoomSession(sessionStorage),
    saveRoomSession: (session) => saveRoomSession(sessionStorage, session),
    clearRoomSession: () => clearRoomSession(sessionStorage),
    savePreferences: (prefs) => savePreferences(localStorage, prefs)
  },
  preferences
);
const prediction = new PredictionController();
const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: "game",
  width: 960,
  height: 540,
  backgroundColor: "#0b1720",
  scene: [LobbyScene, RoomPreviewScene, GameplayScene],
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  render: { antialias: true }
});
if (import.meta.env.DEV) window.game = game;
game.registry.set("store", store);

const runtime = createRuntime({
  store,
  connection: { emit: (event, payload) => connection.emit(event, payload) },
  screenController,
  sampler,
  sender,
  prediction,
  game
});

const overlay = createOverlayController(
  root,
  store,
  {
    createRoom(displayName, element) {
      savePreferences(localStorage, { displayName, element });
      screenController.createRoom(displayName, element);
    },
    joinRoom(roomCode, displayName, element) {
      savePreferences(localStorage, { displayName, element });
      screenController.joinRoom(roomCode, displayName, element);
    },
    selectCharacter(character: Character) {
      screenController.selectCharacter(character);
    },
    setReady(ready) {
      screenController.setReady(ready);
    },
    leaveRoom: () => screenController.leaveRoom(),
    togglePause() {
      const state = store.getState();
      if (state.room && state.snapshot?.phase === "playing") {
        connection.emit("pause:request", {
          protocolVersion: PROTOCOL_VERSION,
          roomId: state.room.roomId
        });
      } else if (state.room && state.snapshot?.phase === "paused") {
        connection.emit("pause:request", {
          protocolVersion: PROTOCOL_VERSION,
          roomId: state.room.roomId
        });
      }
    },
    restart: () => screenController.confirmRestart(),
    confirmRestart: () => screenController.confirmRestart(),
    cancelRestart: () => screenController.cancelRestart()
  },
  {
    // The stage is `display: none` while the lobby shows, so Phaser's FIT scale has to
    // recompute the canvas size as soon as the frame becomes visible again.
    onStageVisibilityChange(visible) {
      if (visible) game.scale.refresh();
    }
  }
);

const connection = createTypedConnection(store, {
  serverUrl,
  io,
  onServerEvent(event, payload) {
    runtime.applyServerEvent(event, payload);
    screenController.applyServerEvent(event, payload);
  },
  onConnected() {
    screenController.onConnected();
    runtime.onConnected();
  },
  onDisconnect() {
    runtime.onDisconnected();
  }
});

const sceneForScreen: Record<ScreenState, string> = {
  lobby: "lobby",
  room: "room-preview",
  countdown: "gameplay",
  "level-cleared": "gameplay",
  game: "gameplay",
  result: "gameplay"
};
function syncScene(): void {
  const key = sceneForScreen[store.getState().screen];
  for (const scene of game.scene.getScenes(true)) {
    if (scene.scene.key !== key) game.scene.stop(scene.scene.key);
  }
  if (!game.scene.isActive(key) && !game.scene.isPaused(key)) game.scene.start(key);
}
store.subscribe(syncScene);
game.events.once("ready", syncScene);

window.addEventListener("keydown", (event) => {
  const state = store.getState();
  if (
    event.code === "Escape" &&
    state.connection === "connected" &&
    state.screen === "game" &&
    (state.snapshot?.phase === "playing" || state.snapshot?.phase === "paused") &&
    state.room
  ) {
    event.preventDefault();
    connection.emit("pause:request", {
      protocolVersion: PROTOCOL_VERSION,
      roomId: state.room.roomId
    });
  }
});

const pingTimer = window.setInterval(() => {
  if (connection.socket.connected) {
    connection.emit("sync:ping", { protocolVersion: PROTOCOL_VERSION, clientTime: Date.now() });
  }
}, 5000);

window.addEventListener("pagehide", () => {
  window.clearInterval(pingTimer);
  runtime.dispose();
  overlay.dispose();
  sampler.dispose();
  connection.close();
  game.destroy(true);
  delete window.game;
});

void preferences;
