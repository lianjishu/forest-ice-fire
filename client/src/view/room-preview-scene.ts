import Phaser from "phaser";
import { getLevel, type Level } from "@forest-ice-fire/shared";
import type { AppStore } from "../app/store";
import { StateRenderer } from "./state-renderer";

export class RoomPreviewScene extends Phaser.Scene {
  private stateRenderer: StateRenderer | null = null;
  private levelId: string | null = null;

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
    if (state.snapshot && state.snapshot.levelId !== this.levelId) {
      this.drawLevel(getLevel(state.snapshot.levelId).level);
    }
  }

  private drawLevel(level: Level): void {
    this.levelId = level.id;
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
