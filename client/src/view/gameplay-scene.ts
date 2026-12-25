import Phaser from "phaser";
import { computeLevelHash, getLevel, type Character, type Level } from "@forest-ice-fire/shared";
import type { AppStore } from "../app/store";
import { StateRenderer, snapshotToRenderPlayers, type RenderFrame } from "./state-renderer";
import { createSharedCameraController, type SharedCameraController } from "./shared-camera";
import { SeparationIndicatorRenderer } from "./separation-indicator-renderer";

export class GameplayScene extends Phaser.Scene {
  private stateRenderer: StateRenderer | null = null;
  private level: Level | null = null;
  private levelHash: string | null = null;
  private lastPlayers: RenderFrame["players"] = [];
  private readonly sharedCamera: SharedCameraController = createSharedCameraController();
  private separationIndicator: SeparationIndicatorRenderer | null = null;
  private reducedMotionQuery: MediaQueryList | null = null;
  private resetKey: string | null = null;
  private previousServerTick = -1;
  private previousPositions = new Map<string, { x: number; y: number; alive: boolean }>();
  private previousEpochs = new Map<string, number>();

  constructor() {
    super("gameplay");
  }

  preload(): void {
    StateRenderer.preload(this);
  }

  create(): void {
    // A stopped scene keeps its instance, so every per-match cache from the previous match must be
    // cleared here. Otherwise starting a second match on the same level leaves levelHash equal to
    // the snapshot hash and update() skips the static draw, leaving only dynamic characters on a
    // blank background.
    this.resetSceneCaches();
    StateRenderer.prepare(this);
    this.stateRenderer = new StateRenderer(this);
    this.separationIndicator = new SeparationIndicatorRenderer(this);
    this.reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    this.sharedCamera.setReducedMotion(this.reducedMotionQuery.matches);
    this.reducedMotionQuery.addEventListener("change", this.onReducedMotionChange);
    this.scale.on(Phaser.Scale.Events.RESIZE, this.onResize, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.onShutdown, this);
    this.lastPlayers = [];
  }

  private readonly onReducedMotionChange = (event: MediaQueryListEvent): void => {
    this.sharedCamera.setReducedMotion(event.matches);
  };

  private onResize(): void {
    this.applyCamera(0);
  }

  private resetSceneCaches(): void {
    this.level = null;
    this.levelHash = null;
    this.resetKey = null;
    this.previousServerTick = -1;
    this.previousPositions.clear();
    this.previousEpochs.clear();
    this.lastPlayers = [];
  }

  private onShutdown(): void {
    this.reducedMotionQuery?.removeEventListener("change", this.onReducedMotionChange);
    this.scale.off(Phaser.Scale.Events.RESIZE, this.onResize, this);
    this.separationIndicator?.destroy();
    this.separationIndicator = null;
    this.stateRenderer?.destroy();
    this.stateRenderer = null;
    this.resetSceneCaches();
  }

  update(_time: number, delta: number): void {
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
    const characters = new Map<string, Character>(
      state?.room?.players.map((player) => [player.playerId, player.character] as const) ?? []
    );
    const renderFrame = this.registry.get("renderFrame") as RenderFrame | undefined;
    if (renderFrame?.level.id === snapshot.levelId) {
      this.lastPlayers = renderFrame.players;
    } else {
      this.lastPlayers = snapshotToRenderPlayers(
        snapshot,
        state?.localPlayerId ?? null,
        characters
      );
    }
    if (snapshot.phase === "level-cleared") {
      // The level-cleared phase carries no per-player flag, so the cheer is derived here.
      this.lastPlayers = this.lastPlayers.map((player) => ({ ...player, cheering: true }));
    }
    this.stateRenderer.updatePlayers(
      this.lastPlayers,
      snapshot.collectedGemIds,
      snapshot.activatedCheckpointIds
    );
    const nextEpochs = new Map(
      snapshot.players.map((player) => [player.playerId, player.connectionEpoch])
    );
    const discontinuity =
      this.resetKey !== `${snapshot.runId}:${snapshot.levelAttemptId}` ||
      snapshot.serverTick < this.previousServerTick ||
      snapshot.players.some((player) => {
        const previous = this.previousPositions.get(player.playerId);
        return (
          (this.previousEpochs.get(player.playerId) ?? -1) !== player.connectionEpoch ||
          (previous !== undefined &&
            (previous.alive !== player.alive ||
              (previous.alive &&
                player.alive &&
                Math.hypot(previous.x - player.x, previous.y - player.y) > 256)))
        );
      });
    if (discontinuity) {
      const level = this.level;
      if (!level) return;
      this.sharedCamera.reset(this.lastPlayers, level);
      this.resetKey = `${snapshot.runId}:${snapshot.levelAttemptId}`;
    }
    this.previousServerTick = snapshot.serverTick;
    this.previousEpochs = nextEpochs;
    this.previousPositions = new Map(
      this.lastPlayers.map((player) => [
        player.playerId,
        { x: player.x, y: player.y, alive: player.alive }
      ])
    );
    this.applyCamera(delta / 1000);
  }

  private applyCamera(dtSeconds: number): void {
    if (!this.level || !this.stateRenderer) return;
    const viewport = { width: this.cameras.main.width, height: this.cameras.main.height };
    const state = this.sharedCamera.update(this.lastPlayers, this.level, viewport, dtSeconds);
    this.cameras.main.setZoom(state.zoom);
    this.cameras.main.centerOn(state.x, state.y);
    this.separationIndicator?.draw(state, viewport);
  }
}
