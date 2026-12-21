import Phaser from "phaser";
import { getLevel, type Level } from "@forest-ice-fire/shared";
import type { AppState, AppStore } from "../app/store";
import { StateRenderer, type RenderPlayer } from "./state-renderer";

export class RoomPreviewScene extends Phaser.Scene {
  private stateRenderer: StateRenderer | null = null;
  private levelId: string | null = null;
  private level: Level | null = null;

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
    // Called every frame so the idle breathing and 3D strip animations keep playing; a change of
    // character rebuilds that player's sprite inside the renderer.
    this.stateRenderer.updatePlayers(this.previewPlayers(state));
  }

  /** Draw each seated player at their spawn point, idling in the character they picked. */
  private previewPlayers(state: Readonly<AppState>): RenderPlayer[] {
    const room = state.room;
    const level = this.level;
    if (!room || !level) return [];
    return room.players.map((player) => {
      const spawn = level.spawns[player.element];
      return {
        playerId: player.playerId,
        x: spawn.x,
        y: spawn.y,
        vx: 0,
        vy: 0,
        grounded: true,
        character: player.character,
        element: player.element,
        facing: 1,
        alive: true,
        invulnerable: false,
        local: player.playerId === state.localPlayerId
      };
    });
  }

  private drawLevel(level: Level): void {
    this.levelId = level.id;
    this.level = level;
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
