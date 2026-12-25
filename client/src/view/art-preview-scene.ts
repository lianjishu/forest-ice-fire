import Phaser from "phaser";
import { LEVELS, getLevel, type Level } from "@forest-ice-fire/shared";
import { StateRenderer, type RenderFrame, type RenderPlayer } from "./state-renderer";

/** Every valid `?level=` value, in the order the number keys cycle them. */
export const PREVIEW_LEVEL_IDS: readonly string[] = LEVELS.map((level) => level.id);

/** Fall back to the first level when the URL asks for an unknown id. */
export function resolvePreviewLevel(levelId: string | null | undefined): Level {
  if (levelId && PREVIEW_LEVEL_IDS.includes(levelId)) return getLevel(levelId).level;
  return LEVELS[0];
}

export interface PreviewToggles {
  /** Paint every gem as already collected. */
  gemsCollected: boolean;
  /** Paint every checkpoint as already activated. */
  checkpointsActivated: boolean;
}

/**
 * Build the render frame for one preview level: the two classic characters standing on their
 * spawns, with the collectible/checkpoint states driven by the toggles. Pure so a unit test can
 * cover it without a running Phaser scene.
 */
export function previewFrameFor(level: Level, toggles: PreviewToggles): RenderFrame {
  const casts = [
    { element: "fire", character: "fire-kenney" },
    { element: "ice", character: "ice-kenney" }
  ] as const;
  const players: RenderPlayer[] = casts.map(({ element, character }) => {
    const spawn = level.spawns[element];
    return {
      playerId: element,
      x: spawn.x,
      y: spawn.y,
      vx: 0,
      vy: 0,
      grounded: true,
      character,
      element,
      facing: 1,
      alive: true,
      invulnerable: false,
      local: element === "fire"
    };
  });
  return {
    level,
    players,
    collectedGemIds: toggles.gemsCollected ? level.gems.map((gem) => gem.id) : [],
    activatedCheckpointIds: toggles.checkpointsActivated
      ? level.checkpoints.map((checkpoint) => checkpoint.id)
      : []
  };
}

const PAN_SPEED = 640;
const ZOOM_STEP = 0.15;
const ZOOM_MIN = 0.4;
const ZOOM_MAX = 3;

/**
 * Dev-only static-art review scene (`/art-preview.html`).
 *
 * Renders any level's full art (static layer + gems/checkpoints/exits + the two classic players)
 * straight from the shared level data - no server, no room, no playthrough. Number keys switch
 * levels, arrows pan, Q/E zoom, R recentres on the spawn, G/C toggle the collected/activated
 * overlays. The page is not part of the production build (it is not a rollup input), so nothing
 * here needs a runtime DEV guard.
 */
export class ArtPreviewScene extends Phaser.Scene {
  private stateRenderer: StateRenderer | null = null;
  private level: Level = LEVELS[0];
  private readonly toggles: PreviewToggles = { gemsCollected: false, checkpointsActivated: false };
  private hud: Phaser.GameObjects.Text | null = null;
  private hintObjects: Phaser.GameObjects.GameObject[] = [];
  private keys: Record<string, Phaser.Input.Keyboard.Key> = {};

  constructor() {
    super("art-preview");
  }

  preload(): void {
    StateRenderer.preload(this);
  }

  create(): void {
    StateRenderer.prepare(this);
    this.stateRenderer = new StateRenderer(this);
    // The boot script parses `?level=` and hands it over through the registry so this scene never
    // touches `window` and stays testable in Node.
    const requested = this.registry.get("previewLevelId") as string | undefined;
    this.level = resolvePreviewLevel(requested);
    const keyboard = this.input.keyboard;
    if (keyboard) {
      this.keys = keyboard.addKeys("LEFT,RIGHT,UP,DOWN,A,D,W,S,Q,E,R,G,C,ONE,TWO,THREE") as Record<
        string,
        Phaser.Input.Keyboard.Key
      >;
    }
    this.hud = this.add
      .text(12, 10, "", {
        fontFamily: "monospace",
        fontSize: "14px",
        color: "#d6f2ff",
        backgroundColor: "#08202ccc",
        padding: { x: 8, y: 6 }
      })
      .setScrollFactor(0)
      .setDepth(1000);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.onShutdown);
    this.loadLevel();
  }

  update(_time: number, delta: number): void {
    const camera = this.cameras.main;
    const step = (PAN_SPEED * delta) / 1000 / camera.zoom;
    if (this.isDown("LEFT") || this.isDown("A")) camera.scrollX -= step;
    if (this.isDown("RIGHT") || this.isDown("D")) camera.scrollX += step;
    if (this.isDown("UP") || this.isDown("W")) camera.scrollY -= step;
    if (this.isDown("DOWN") || this.isDown("S")) camera.scrollY += step;
    if (this.justPressed("Q")) this.setZoom(camera.zoom - ZOOM_STEP);
    if (this.justPressed("E")) this.setZoom(camera.zoom + ZOOM_STEP);
    if (this.justPressed("R")) this.centerOnSpawn();
    if (this.justPressed("G")) {
      this.toggles.gemsCollected = !this.toggles.gemsCollected;
      this.redraw();
    }
    if (this.justPressed("C")) {
      this.toggles.checkpointsActivated = !this.toggles.checkpointsActivated;
      this.redraw();
    }
    for (let index = 0; index < 3; index += 1) {
      if (
        this.justPressed(["ONE", "TWO", "THREE"][index]!) &&
        PREVIEW_LEVEL_IDS[index] !== this.level.id
      ) {
        this.level = resolvePreviewLevel(PREVIEW_LEVEL_IDS[index]);
        this.loadLevel();
      }
    }
    this.stateRenderer?.updatePlayers(previewFrameFor(this.level, this.toggles).players);
    this.refreshHud();
  }

  private isDown(name: string): boolean {
    return this.keys[name]?.isDown === true;
  }

  /** True exactly once per press, so a held key does not retrigger the action every frame. */
  private justPressed(name: string): boolean {
    const key = this.keys[name];
    return key ? Phaser.Input.Keyboard.JustDown(key) : false;
  }

  private setZoom(zoom: number): void {
    this.cameras.main.setZoom(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, zoom)));
  }

  private loadLevel(): void {
    this.redraw();
    this.centerOnSpawn();
    for (const object of this.hintObjects) object.destroy();
    this.hintObjects = this.level.teachingHints.map((hint) =>
      this.add
        .text(hint.x, hint.y, hint.text, {
          fontFamily: "system-ui, sans-serif",
          fontSize: "13px",
          color: "#dcece2"
        })
        .setAlpha(0.7)
    );
  }

  private redraw(): void {
    this.stateRenderer?.draw(previewFrameFor(this.level, this.toggles));
  }

  private centerOnSpawn(): void {
    const spawn = this.level.spawns.fire;
    this.cameras.main.centerOn(spawn.x + 200, this.level.worldHeight / 2);
  }

  private refreshHud(): void {
    this.hud?.setText(
      [
        `关卡 ${this.level.id}（${PREVIEW_LEVEL_IDS.findIndex((id) => id === this.level.id) + 1}/3）`,
        "1/2/3 切关 · 方向键/WASD 平移 · Q/E 缩放 · R 回出生点",
        `G 宝石${this.toggles.gemsCollected ? "已拾取" : "未拾取"} · C 检查点${this.toggles.checkpointsActivated ? "已激活" : "未激活"}`
      ].join("\n")
    );
  }

  private readonly onShutdown = (): void => {
    for (const object of this.hintObjects) object.destroy();
    this.hintObjects = [];
    this.hud?.destroy();
    this.hud = null;
    this.stateRenderer?.destroy();
    this.stateRenderer = null;
  };
}
