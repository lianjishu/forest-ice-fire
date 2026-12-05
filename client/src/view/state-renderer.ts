import type Phaser from "phaser";
import {
  CHARACTER_RENDER_HEIGHT,
  CHARACTER_RENDER_WIDTH,
  type RenderFrame,
  type RenderPlayer
} from "./render-state";
import {
  CHARACTER_ART_HEIGHT,
  buildCharacterTextures,
  characterTexture,
  hasIceTextures,
  hasReduxTextures,
  preloadArt,
  type CharacterPose
} from "./art-assets";
import { ART_DEPTH, buildIceArt, destroyStaticArt, type StaticArt } from "./ice-art";
import { buildReduxArt } from "./redux-art";
import { dynamicStateChanged } from "./dynamic-state";

export { snapshotToRenderPlayers, toRenderPixel } from "./render-state";
export type { RenderFrame, RenderPlayer } from "./render-state";
export { dynamicStateChanged } from "./dynamic-state";

const PALETTES = {
  forest: { sky: 0x102b24, ground: 0x294c38, platform: 0x4c6650, accent: 0x92c68f },
  "ice-cave": { sky: 0x102733, ground: 0x294451, platform: 0x537484, accent: 0x9bdff1 },
  fire: { sky: 0x2c1915, ground: 0x49302a, platform: 0x735347, accent: 0xf1aa71 }
} as const;

/** Body height maps to the sprite's opaque area, so feet land on the physics-body bottom. */
const CHARACTER_SCALE = CHARACTER_RENDER_HEIGHT / CHARACTER_ART_HEIGHT;
/** Horizontal speed above which the walk cycle plays instead of the idle pose. */
const WALK_SPEED_THRESHOLD = 12;
const WALK_FRAME_MS = 140;

export class StateRenderer {
  private readonly dynamic: Phaser.GameObjects.Graphics;
  private readonly playerSprites = new Map<string, Phaser.GameObjects.Image>();
  private lastFrame: RenderFrame | null = null;
  private levelId: string | null = null;
  private staticArt: StaticArt | null = null;
  private artReady = false;

  constructor(private readonly scene: Phaser.Scene) {
    this.dynamic = scene.add.graphics().setDepth(0);
  }

  /** Queue the Kenney art. Call from the scene's `preload`. */
  static preload(scene: Phaser.Scene): void {
    preloadArt(scene);
  }

  /** Bake the recoloured character textures. Call from the scene's `create`. */
  static prepare(scene: Phaser.Scene): void {
    buildCharacterTextures(scene);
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

    for (const hazard of level.hazards) {
      graphics.fillStyle(hazard.kind === "lava" ? 0xe36f3d : 0x3f9dcc, 0.85);
      graphics.fillRect(hazard.x, hazard.y, hazard.width, hazard.height);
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
      const active = frame.activatedCheckpointIds.includes(checkpoint.id);
      const color = checkpoint.element === "fire" ? 0xffa26b : 0x95e3ff;
      graphics.fillStyle(color, active ? 0.3 : 0.1);
      graphics.fillRect(checkpoint.x, checkpoint.y, checkpoint.width, checkpoint.height);
      graphics.lineStyle(2, color, active ? 1 : 0.4);
      graphics.strokeRect(checkpoint.x, checkpoint.y, checkpoint.width, checkpoint.height);
      if (active) {
        graphics.fillStyle(0xffffff, 0.9);
        graphics.fillCircle(checkpoint.x + checkpoint.width / 2, checkpoint.y + 10, 3);
      }
    }
    for (const exit of level.exits) {
      const color = exit.element === "fire" ? 0xffa26b : 0x95e3ff;
      graphics.fillStyle(color, 0.16);
      graphics.fillRect(exit.x, exit.y, exit.width, exit.height);
      graphics.lineStyle(3, color, 0.9);
      graphics.strokeRect(exit.x, exit.y, exit.width, exit.height);
      // Door arch hint so the exit reads as a way out rather than an empty frame.
      graphics.fillStyle(color, 0.55);
      graphics.fillCircle(exit.x + exit.width / 2, exit.y + exit.width / 2, exit.width * 0.28);
    }
  }

  private syncPlayerSprites(players: readonly RenderPlayer[]): void {
    const seen = new Set<string>();
    for (const player of players) {
      if (!player.alive) continue;
      seen.add(player.playerId);
      this.syncPlayerSprite(player);
    }
    for (const [id, sprite] of this.playerSprites) {
      if (!seen.has(id)) {
        sprite.destroy();
        this.playerSprites.delete(id);
      }
    }
  }

  private syncPlayerSprite(player: RenderPlayer): void {
    let sprite = this.playerSprites.get(player.playerId);
    if (!sprite) {
      sprite = this.scene.add
        .image(0, 0, characterTexture(player.element, "stand"))
        .setOrigin(0.5, 1)
        .setScale(CHARACTER_SCALE)
        .setDepth(10);
      this.playerSprites.set(player.playerId, sprite);
    }
    const pose = this.poseFor(player);
    const texture = characterTexture(player.element, pose);
    if (sprite.texture.key !== texture) sprite.setTexture(texture);
    sprite.setPosition(player.x + CHARACTER_RENDER_WIDTH / 2, player.y + CHARACTER_RENDER_HEIGHT);
    sprite.setFlipX(player.facing < 0);
    sprite.setAlpha(player.invulnerable ? 0.45 : 1);
  }

  private poseFor(player: RenderPlayer): CharacterPose {
    if (!player.grounded) return player.vy < 0 ? "jump" : "fall";
    if (Math.abs(player.vx) > WALK_SPEED_THRESHOLD) {
      return Math.floor(this.scene.time.now / WALK_FRAME_MS) % 2 === 0 ? "walk1" : "walk2";
    }
    return "stand";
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
    if (this.staticArt) destroyStaticArt(this.staticArt);
    this.staticArt = null;
    this.dynamic.destroy();
    this.lastFrame = null;
    this.levelId = null;
  }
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
