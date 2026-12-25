import Phaser from "phaser";
import { getLevel, type Level } from "@forest-ice-fire/shared";
import type { AppStore } from "../app/store";
import { StateRenderer } from "./state-renderer";
import { createRoomPreviewPlayers } from "./room-preview-players";

export class RoomPreviewScene extends Phaser.Scene {
  private stateRenderer: StateRenderer | null = null;

  constructor() {
    super("room-preview");
  }

  preload(): void {
    StateRenderer.preload(this);
  }

  create(): void {
    StateRenderer.prepare(this);
    this.stateRenderer = new StateRenderer(this);
    this.cameras.main.centerOn(480, 270);
    this.cameras.main.setZoom(0.5);
    this.drawLevel(getLevel("forest-01").level);
  }

  update(): void {
    const store = this.registry.get("store") as AppStore | undefined;
    const state = store?.getState();
    if (!state || !this.stateRenderer) return;
    // Called every frame so the idle breathing and 3D strip animations keep playing; a change of
    // character rebuilds that player's sprite inside the renderer.
    this.stateRenderer.updatePlayers(
      createRoomPreviewPlayers(state.room, state.localPlayerId)
    );
  }

  private drawLevel(level: Level): void {
    this.stateRenderer?.draw({
      level,
      players: [],
      collectedGemIds: [],
      activatedCheckpointIds: []
    });
    for (const hint of level.teachingHints) {
      this.add
        .text(hint.x, hint.y, hint.text, {
          fontFamily: "system-ui, sans-serif",
          fontSize: "13px",
          color: "#dcece2"
        })
        .setAlpha(0.7);
    }
  }
}
