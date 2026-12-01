import Phaser from "phaser";
import { computeLevelHash, getLevel, type Level } from "@forest-ice-fire/shared";
import type { AppStore } from "../app/store";
import { StateRenderer, snapshotToRenderPlayers, type RenderFrame } from "./state-renderer";

export class GameplayScene extends Phaser.Scene {
  private stateRenderer: StateRenderer | null = null;
  private level: Level | null = null;
  private levelHash: string | null = null;
  private lastPlayers: RenderFrame["players"] = [];

  constructor() {
    super("gameplay");
  }

  create(): void {
    this.stateRenderer = new StateRenderer(this);
    this.lastPlayers = [];
  }

  update(): void {
    const store = this.registry.get("store") as AppStore | undefined;
    const state = store?.getState();
    const snapshot = state?.snapshot;
    if (!snapshot || !this.stateRenderer) return;
    if (this.levelHash !== snapshot.levelHash) {
      const validated = getLevel(snapshot.levelId);
      if (
        validated.hash !== snapshot.levelHash ||
        computeLevelHash(validated.level) !== snapshot.levelHash
      ) {
        return;
      }
      this.level = validated.level;
      this.levelHash = snapshot.levelHash;
      this.stateRenderer.draw({
        level: this.level,
        players: [],
        collectedGemIds: snapshot.collectedGemIds,
        activatedCheckpointIds: snapshot.activatedCheckpointIds
      });
      for (const hint of this.level.teachingHints) {
        this.add
          .text(hint.x, hint.y, hint.text, {
            fontFamily: "system-ui, sans-serif",
            fontSize: "13px",
            color: "#dcece2"
          })
          .setAlpha(0.7);
      }
    }
    const elements = new Map(
      state?.room?.players.map((player) => [player.playerId, player.element] as const) ?? []
    );
    const renderFrame = this.registry.get("renderFrame") as RenderFrame | undefined;
    if (renderFrame?.level.id === snapshot.levelId) {
      this.lastPlayers = renderFrame.players;
    } else {
      this.lastPlayers = snapshotToRenderPlayers(snapshot, state?.localPlayerId ?? null, elements);
    }
    this.stateRenderer.updatePlayers(this.lastPlayers);
    if (this.lastPlayers[0]) {
      this.cameras.main.centerOn(this.lastPlayers[0].x + 11, this.lastPlayers[0].y + 15);
    }
  }
}
