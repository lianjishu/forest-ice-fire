import type Phaser from "phaser";
import { type RenderFrame, type RenderPlayer } from "./render-state";
import {
  buildCharacterTextures,
  clampTileTextureWrap,
  hasIceTextures,
  hasReduxTextures,
  preloadArt,
  preloadCharacterArt
} from "./art-assets";
import { ART_DEPTH, buildIceArt, destroyStaticArt, type StaticArt } from "./ice-art";
import { buildReduxArt } from "./redux-art";
import { dynamicStateChanged } from "./dynamic-state";
import { createCharacterSprite, type CharacterSprite } from "./character-sprite";

export { snapshotToRenderPlayers, toRenderPixel } from "./render-state";
export type { RenderFrame, RenderPlayer } from "./render-state";
export { dynamicStateChanged } from "./dynamic-state";

const PALETTES = {
  forest: { sky: 0x102b24, ground: 0x294c38, platform: 0x4c6650, accent: 0x92c68f },
  "ice-cave": { sky: 0x102733, ground: 0x294451, platform: 0x537484, accent: 0x9bdff1 },
  fire: { sky: 0x2c1915, ground: 0x49302a, platform: 0x735347, accent: 0xf1aa71 }
} as const;

interface WorldLabel {
  text: Phaser.GameObjects.Text;
  value: string;
  color: string;
}

type CheckpointSpec = RenderFrame["level"]["checkpoints"][number];
type ExitSpec = RenderFrame["level"]["exits"][number];
type Element = CheckpointSpec["element"];

interface ElementLook {
  /** Fill colour of the element's banner and door frame. */
  main: number;
  /** Tint for highlights, portal glow and label text. */
  light: number;
  /** Dark ink for glyphs drawn on `main`. */
  ink: number;
  /** CSS colour of the floating world label. */
  label: string;
}

const ELEMENT_LOOKS: Record<Element, ElementLook> = {
  fire: { main: 0xffa26b, light: 0xffd9bd, ink: 0x4a2410, label: "#ffd9bd" },
  ice: { main: 0x95e3ff, light: 0xd6f4ff, ink: 0x0f3f56, label: "#c9f0ff" }
};

/** Muted palette for a checkpoint nobody has activated yet. */
const INACTIVE_LOOK = {
  pedestal: 0x7e9088,
  pole: 0x8d9e96,
  banner: 0x7c8d85,
  bannerEdge: 0xa9b8b1,
  ink: 0x2f4039,
  label: "#cfdad4"
} as const;

const ELEMENT_NAMES: Record<Element, string> = { fire: "火", ice: "冰" };

/** Depth of the floating labels: above the dynamic layer, below the character sprites. */
const LABEL_DEPTH = 5;
const LABEL_FONT = "system-ui, sans-serif";
const LABEL_STROKE = "#0b1f19";

export class StateRenderer {
  private readonly dynamic: Phaser.GameObjects.Graphics;
  private readonly playerSprites = new Map<string, CharacterSprite>();
  private readonly worldLabels = new Map<string, WorldLabel>();
  private lastFrame: RenderFrame | null = null;
  private levelId: string | null = null;
  private staticArt: StaticArt | null = null;
  private artReady = false;
  private lastTime: number | null = null;

  constructor(private readonly scene: Phaser.Scene) {
    this.dynamic = scene.add.graphics().setDepth(0);
  }

  /** Queue all level and character art. Call from the scene's `preload`. */
  static preload(scene: Phaser.Scene): void {
    preloadArt(scene);
    preloadCharacterArt(scene);
  }

  /** Bake the recoloured character textures and the 3D animations. Call from the scene's `create`. */
  static prepare(scene: Phaser.Scene): void {
    buildCharacterTextures(scene);
    // Tiles are stretched well past their natural size; clamping stops Phaser's REPEAT wrap from
    // bleeding the green top rows into the transparent bottom edge of half-height platforms.
    clampTileTextureWrap(scene);
  }

  draw(frame: RenderFrame): void {
    this.lastFrame = frame;
    const { level } = frame;
    const palette = PALETTES[level.theme];
    const camera = this.scene.cameras.main;
    camera.setBounds(0, 0, level.worldWidth, level.worldHeight);
    camera.setBackgroundColor(palette.sky);

    if (this.levelId !== level.id) this.rebuildStaticArt(frame);
    this.drawDynamicLayer(frame);
    this.syncPlayerSprites(frame.players);
  }

  private rebuildStaticArt(frame: RenderFrame): void {
    if (this.staticArt) destroyStaticArt(this.staticArt);
    this.staticArt = null;
    this.clearWorldLabels();
    this.levelId = frame.level.id;
    const { theme } = frame.level;
    const reduxTheme = theme === "forest" || theme === "fire" ? theme : null;
    this.artReady =
      (theme === "ice-cave" && hasIceTextures(this.scene)) ||
      (reduxTheme !== null && hasReduxTextures(this.scene, reduxTheme));

    if (theme === "ice-cave" && this.artReady) {
      this.staticArt = buildIceArt(this.scene, frame.level);
    } else if (reduxTheme !== null && this.artReady) {
      this.staticArt = buildReduxArt(this.scene, frame.level, reduxTheme);
    } else {
      this.staticArt = buildFallbackArt(this.scene, frame.level);
    }
    this.destroyPlayerSprites();
  }

  private drawDynamicLayer(frame: RenderFrame): void {
    const { level } = frame;
    const palette = PALETTES[level.theme];
    const graphics = this.dynamic;
    graphics.clear();

    // The art path paints its own sky; the fallback still needs the flat fill.
    if (!this.artReady) {
      graphics.fillStyle(palette.sky, 1);
      graphics.fillRect(0, 0, level.worldWidth, level.worldHeight);
      graphics.fillStyle(palette.accent, 0.06);
      for (let x = 0; x < level.worldWidth; x += 240) {
        graphics.fillCircle(x, 80 + (x % 120), 120);
      }
      for (const platform of level.platforms) {
        graphics.fillStyle(platform.oneWay ? palette.platform : palette.ground, 1);
        graphics.fillRect(platform.x, platform.y, platform.width, platform.height);
        graphics.fillStyle(palette.accent, 0.55);
        graphics.fillRect(platform.x, platform.y, platform.width, 3);
      }
    }

    // The Redux static art paints hazards as pits cut into the ground; the flat bands are only
    // needed for the ice-cave theme (which has no hazard art yet) and the fallback path.
    if (!this.artReady || level.theme === "ice-cave") {
      for (const hazard of level.hazards) {
        graphics.fillStyle(hazard.kind === "lava" ? 0xe36f3d : 0x3f9dcc, 0.85);
        graphics.fillRect(hazard.x, hazard.y, hazard.width, hazard.height);
      }
    }
    for (const gem of level.gems) {
      if (frame.collectedGemIds.includes(gem.id)) continue;
      const color = gem.element === "fire" ? 0xffad6e : 0x9de6ff;
      const centerX = gem.x + 6;
      const centerY = gem.y + 7;
      graphics.fillStyle(color, 0.22);
      graphics.fillCircle(centerX, centerY, 11);
      graphics.fillStyle(color, 1);
      graphics.fillTriangle(gem.x + 6, gem.y, gem.x, gem.y + 7, gem.x + 12, gem.y + 7);
      graphics.fillTriangle(gem.x, gem.y + 7, gem.x + 12, gem.y + 7, gem.x + 6, gem.y + 14);
      graphics.fillStyle(0xffffff, 0.65);
      graphics.fillCircle(centerX - 2, centerY - 2, 1.6);
    }
    for (const checkpoint of level.checkpoints) {
      drawCheckpoint(graphics, checkpoint, frame.activatedCheckpointIds.includes(checkpoint.id));
    }
    for (const exit of level.exits) {
      drawExit(graphics, exit);
    }
    this.syncWorldLabels(frame);
  }

  /**
   * Floating labels above checkpoints and exits.
   *
   * They live outside the Graphics buffer because Graphics cannot draw text, so they are created
   * once per level object and only their text/colour changes when a checkpoint activates.
   */
  private syncWorldLabels(frame: RenderFrame): void {
    const desired = new Map<string, { x: number; y: number; value: string; color: string }>();
    for (const checkpoint of frame.level.checkpoints) {
      const active = frame.activatedCheckpointIds.includes(checkpoint.id);
      desired.set(`checkpoint:${checkpoint.id}`, {
        x: checkpoint.x + checkpoint.width / 2,
        y: checkpoint.y - 6,
        value: active ? "检查点 · 已激活" : "检查点 · 未激活",
        color: active ? ELEMENT_LOOKS[checkpoint.element].label : INACTIVE_LOOK.label
      });
    }
    for (const exit of frame.level.exits) {
      desired.set(`exit:${exit.id}`, {
        x: exit.x + exit.width / 2,
        y: exit.y - 6,
        value: `${ELEMENT_NAMES[exit.element]} · 出口`,
        color: ELEMENT_LOOKS[exit.element].label
      });
    }
    for (const [key, entry] of this.worldLabels) {
      if (desired.has(key)) continue;
      entry.text.destroy();
      this.worldLabels.delete(key);
    }
    for (const [key, spec] of desired) {
      const existing = this.worldLabels.get(key);
      if (existing) {
        if (existing.value !== spec.value) {
          existing.text.setText(spec.value);
          existing.value = spec.value;
        }
        if (existing.color !== spec.color) {
          existing.text.setColor(spec.color);
          existing.color = spec.color;
        }
        continue;
      }
      const text = this.scene.add
        .text(spec.x, spec.y, spec.value, {
          fontFamily: LABEL_FONT,
          fontSize: "11px",
          fontStyle: "bold",
          color: spec.color,
          stroke: LABEL_STROKE,
          strokeThickness: 3
        })
        .setOrigin(0.5, 1)
        .setDepth(LABEL_DEPTH);
      this.worldLabels.set(key, { text, value: spec.value, color: spec.color });
    }
  }

  private clearWorldLabels(): void {
    for (const entry of this.worldLabels.values()) entry.text.destroy();
    this.worldLabels.clear();
  }

  private syncPlayerSprites(players: readonly RenderPlayer[]): void {
    const now = this.scene.time.now;
    const dtSeconds =
      this.lastTime === null ? 0 : Math.max(0, Math.min(now - this.lastTime, 100)) / 1000;
    this.lastTime = now;
    const platforms = this.lastFrame?.level.platforms ?? [];
    const seen = new Set<string>();
    for (const player of players) {
      seen.add(player.playerId);
      this.syncPlayerSprite(player, platforms, dtSeconds, now);
    }
    for (const [id, sprite] of this.playerSprites) {
      if (!seen.has(id)) {
        sprite.destroy();
        this.playerSprites.delete(id);
      }
    }
  }

  private syncPlayerSprite(
    player: RenderPlayer,
    platforms: RenderFrame["level"]["platforms"],
    dtSeconds: number,
    nowMs: number
  ): void {
    let sprite = this.playerSprites.get(player.playerId);
    // A character change (or the first sight of the player) builds a new controller; the old one
    // owns its sprite, shadow and ghost, so it must be destroyed rather than reused.
    if (sprite && sprite.character !== player.character) {
      sprite.destroy();
      sprite = undefined;
    }
    if (!sprite) {
      sprite = createCharacterSprite(this.scene, player, platforms);
      this.playerSprites.set(player.playerId, sprite);
    }
    // Dead players are passed through: option A shows a hurt pose where the body died.
    sprite.update(player, dtSeconds, nowMs);
  }

  updatePlayers(
    players: readonly RenderPlayer[],
    collectedGemIds?: readonly string[],
    activatedCheckpointIds?: readonly string[]
  ): void {
    if (!this.lastFrame) return;
    const next: RenderFrame = {
      ...this.lastFrame,
      players,
      collectedGemIds: collectedGemIds ?? this.lastFrame.collectedGemIds,
      activatedCheckpointIds: activatedCheckpointIds ?? this.lastFrame.activatedCheckpointIds
    };
    const dynamicChanged = dynamicStateChanged(this.lastFrame, next);
    this.lastFrame = next;
    // Repaint the shared graphics buffer only when the gem/checkpoint sets changed, not per frame.
    if (dynamicChanged) this.drawDynamicLayer(next);
    this.syncPlayerSprites(players);
  }

  private destroyPlayerSprites(): void {
    for (const sprite of this.playerSprites.values()) sprite.destroy();
    this.playerSprites.clear();
  }

  destroy(): void {
    this.destroyPlayerSprites();
    this.clearWorldLabels();
    if (this.staticArt) destroyStaticArt(this.staticArt);
    this.staticArt = null;
    this.dynamic.destroy();
    this.lastFrame = null;
    this.levelId = null;
    this.lastTime = null;
  }
}

/**
 * Draw a checkpoint as a banner on a pole instead of a bare rectangle.
 *
 * Inactive checkpoints are a dim grey silhouette; activated ones light up in their element
 * colour, carry a white check badge, and show a flame (fire) or crystal (ice) glyph, so both the
 * state and the element stay readable without relying on colour alone.
 */
function drawCheckpoint(
  graphics: Phaser.GameObjects.Graphics,
  checkpoint: CheckpointSpec,
  active: boolean
): void {
  const look = ELEMENT_LOOKS[checkpoint.element];
  const cx = checkpoint.x + checkpoint.width / 2;
  const top = checkpoint.y;
  const bottom = checkpoint.y + checkpoint.height;
  const bannerX = cx + 1.5;
  const bannerY = top + 8;
  const bannerW = 15;
  const bannerH = 21;

  if (active) {
    // Soft halo behind an activated banner.
    graphics.fillStyle(look.main, 0.1);
    graphics.fillCircle(cx + 4, top + 19, 22);
    graphics.fillStyle(look.main, 0.16);
    graphics.fillCircle(cx + 4, top + 19, 15);
  }
  // Contact shadow and stone pedestal so the pole visibly stands on the ground.
  graphics.fillStyle(0x000000, 0.22);
  graphics.fillEllipse(cx, bottom - 1, 20, 6);
  graphics.fillStyle(active ? 0xd8cbb0 : INACTIVE_LOOK.pedestal, active ? 1 : 0.9);
  graphics.fillRoundedRect(cx - 9, bottom - 7, 18, 7, 2);
  // Pole and finial.
  graphics.fillStyle(active ? 0xf0e6cf : INACTIVE_LOOK.pole, active ? 1 : 0.9);
  graphics.fillRect(cx - 1.5, top + 8, 3, bottom - 7 - (top + 8));
  graphics.fillCircle(cx, top + 8, 3);
  // Banner cloth.
  if (active) {
    graphics.fillStyle(look.main, 1);
    graphics.fillRect(bannerX, bannerY, bannerW, bannerH);
    graphics.fillStyle(0xffffff, 0.22);
    graphics.fillRect(bannerX, bannerY, bannerW, 3);
    graphics.fillStyle(look.ink, 0.35);
    graphics.fillRect(bannerX, bannerY + bannerH - 3, bannerW, 3);
  } else {
    graphics.fillStyle(INACTIVE_LOOK.banner, 0.36);
    graphics.fillRect(bannerX, bannerY, bannerW, bannerH);
    graphics.lineStyle(1.4, INACTIVE_LOOK.bannerEdge, 0.85);
    graphics.strokeRect(bannerX, bannerY, bannerW, bannerH);
  }
  // Element glyph centred on the banner.
  const gx = bannerX + bannerW / 2;
  const gy = bannerY + bannerH / 2;
  const ink = active ? look.ink : INACTIVE_LOOK.ink;
  const inkAlpha = active ? 1 : 0.7;
  if (checkpoint.element === "fire") {
    graphics.fillStyle(ink, inkAlpha);
    graphics.fillTriangle(gx - 2.9, gy + 0.8, gx + 2.9, gy + 0.8, gx + 0.6, gy - 5);
    graphics.fillCircle(gx, gy + 1.4, 3);
    if (active) {
      graphics.fillStyle(0xffd27a, 0.95);
      graphics.fillCircle(gx, gy + 1.9, 1.3);
    }
  } else {
    graphics.fillStyle(ink, inkAlpha);
    graphics.fillTriangle(gx, gy - 5.2, gx - 3.2, gy + 0.3, gx + 3.2, gy + 0.3);
    graphics.fillTriangle(gx - 3.2, gy + 0.3, gx + 3.2, gy + 0.3, gx, gy + 5.4);
    if (active) {
      graphics.fillStyle(look.light, 0.9);
      graphics.fillTriangle(gx, gy - 2.6, gx - 1.6, gy + 0.1, gx + 1.6, gy + 0.1);
    }
  }
  // White check badge on the banner's top-right corner marks an activated checkpoint.
  if (active) {
    const bx = bannerX + bannerW + 0.5;
    const by = bannerY + 0.5;
    graphics.fillStyle(0xffffff, 0.96);
    graphics.fillCircle(bx, by, 4.8);
    graphics.lineStyle(1.9, 0x1f6b3a, 1);
    graphics.lineBetween(bx - 2.2, by + 0.1, bx - 0.5, by + 1.9);
    graphics.lineBetween(bx - 0.5, by + 1.9, bx + 2.4, by - 1.9);
  }
}

/**
 * Draw an exit as an arched doorway with a right-pointing arrow.
 *
 * The tall doorway silhouette is deliberately different from the banner-shaped checkpoint, so the
 * two interactables never read as the same object.
 */
function drawExit(graphics: Phaser.GameObjects.Graphics, exit: ExitSpec): void {
  const look = ELEMENT_LOOKS[exit.element];
  const cx = exit.x + exit.width / 2;
  const bottom = exit.y + exit.height;
  const radius = exit.width / 2;
  const archY = exit.y + radius;
  const inset = 5;

  graphics.fillStyle(0x000000, 0.24);
  graphics.fillEllipse(cx, bottom - 1, exit.width, 8);
  // Frame: a rectangle topped by a semicircle.
  graphics.fillStyle(look.main, 1);
  graphics.fillRect(exit.x, archY, exit.width, exit.height - radius);
  graphics.fillCircle(cx, archY, radius);
  // Recessed dark opening with a soft portal glow.
  graphics.fillStyle(0x0d221d, 0.8);
  graphics.fillRect(exit.x + inset, archY, exit.width - inset * 2, exit.height - radius);
  graphics.fillCircle(cx, archY, radius - inset);
  const portalY = archY + 8;
  graphics.fillStyle(look.main, 0.3);
  graphics.fillCircle(cx, portalY, 15);
  graphics.fillStyle(look.light, 0.28);
  graphics.fillCircle(cx, portalY, 10);
  // Bright threshold on the ground.
  graphics.fillStyle(look.light, 0.9);
  graphics.fillRect(exit.x + inset - 1, bottom - 3, exit.width - (inset - 1) * 2, 3);
  // Arrow pointing through the door.
  graphics.fillStyle(0xffffff, 0.95);
  graphics.fillRect(cx - 8, portalY - 2, 10, 4);
  graphics.fillTriangle(cx + 2, portalY - 6, cx + 10, portalY, cx + 2, portalY + 6);
}

/** The pre-art look, kept for the forest and fire levels until they get their own packs. */
function buildFallbackArt(scene: Phaser.Scene, level: RenderFrame["level"]): StaticArt {
  const graphics = scene.add.graphics().setDepth(ART_DEPTH.platform);
  const palette = PALETTES[level.theme];
  graphics.fillStyle(palette.sky, 1);
  graphics.fillRect(0, 0, level.worldWidth, level.worldHeight);
  graphics.fillStyle(palette.accent, 0.06);
  for (let x = 0; x < level.worldWidth; x += 240) {
    graphics.fillCircle(x, 80 + (x % 120), 120);
  }
  for (const platform of level.platforms) {
    graphics.fillStyle(platform.oneWay ? palette.platform : palette.ground, 1);
    graphics.fillRect(platform.x, platform.y, platform.width, platform.height);
    graphics.fillStyle(palette.accent, 0.55);
    graphics.fillRect(platform.x, platform.y, platform.width, 3);
  }
  return { objects: [graphics] };
}
