import Phaser from "phaser";
import {
  CHARACTER_RENDER_HEIGHT,
  CHARACTER_RENDER_WIDTH,
  type RenderFrame,
  type RenderPlayer
} from "./render-state";

export { snapshotToRenderPlayers, toRenderPixel } from "./render-state";
export type { RenderFrame, RenderPlayer } from "./render-state";

const PALETTES = {
  forest: { sky: 0x102b24, ground: 0x294c38, platform: 0x4c6650, accent: 0x92c68f },
  "ice-cave": { sky: 0x102733, ground: 0x294451, platform: 0x537484, accent: 0x9bdff1 },
  fire: { sky: 0x2c1915, ground: 0x49302a, platform: 0x735347, accent: 0xf1aa71 }
} as const;

export class StateRenderer {
  private readonly graphics: Phaser.GameObjects.Graphics;
  private lastFrame: RenderFrame | null = null;

  constructor(private readonly scene: Phaser.Scene) {
    this.graphics = scene.add.graphics();
  }

  draw(frame: RenderFrame): void {
    this.lastFrame = frame;
    const { level, players } = frame;
    const palette = PALETTES[level.theme];
    const graphics = this.graphics;
    const camera = this.scene.cameras.main;
    camera.setBounds(0, 0, level.worldWidth, level.worldHeight);
    camera.setBackgroundColor(palette.sky);
    graphics.clear();
    graphics.fillStyle(palette.sky, 1);
    graphics.fillRect(0, 0, level.worldWidth, level.worldHeight);
    graphics.fillStyle(palette.accent, 0.06);
    for (let x = 0; x < level.worldWidth; x += 240) graphics.fillCircle(x, 80 + (x % 120), 120);

    for (const platform of level.platforms) {
      graphics.fillStyle(platform.oneWay ? palette.platform : palette.ground, 1);
      graphics.fillRect(platform.x, platform.y, platform.width, platform.height);
      graphics.fillStyle(palette.accent, 0.55);
      graphics.fillRect(platform.x, platform.y, platform.width, 3);
    }
    for (const hazard of level.hazards) {
      graphics.fillStyle(hazard.kind === "lava" ? 0xe36f3d : 0x3f9dcc, 0.85);
      graphics.fillRect(hazard.x, hazard.y, hazard.width, hazard.height);
    }
    for (const gem of level.gems) {
      if (frame.collectedGemIds.includes(gem.id)) continue;
      graphics.fillStyle(gem.element === "fire" ? 0xffad6e : 0x9de6ff, 1);
      graphics.fillTriangle(gem.x + 6, gem.y, gem.x, gem.y + 7, gem.x + 12, gem.y + 7);
      graphics.fillTriangle(gem.x, gem.y + 7, gem.x + 12, gem.y + 7, gem.x + 6, gem.y + 14);
    }
    for (const checkpoint of level.checkpoints) {
      graphics.lineStyle(
        2,
        palette.accent,
        frame.activatedCheckpointIds.includes(checkpoint.id) ? 1 : 0.35
      );
      graphics.strokeRect(checkpoint.x, checkpoint.y, checkpoint.width, checkpoint.height);
    }
    for (const exit of level.exits) {
      graphics.lineStyle(3, exit.element === "fire" ? 0xffa26b : 0x95e3ff, 0.85);
      graphics.strokeRect(exit.x, exit.y, exit.width, exit.height);
    }
    for (const player of players) this.drawPlayer(player);
  }

  private drawPlayer(player: RenderPlayer): void {
    if (!player.alive) return;
    const graphics = this.graphics;
    const width = CHARACTER_RENDER_WIDTH;
    const height = CHARACTER_RENDER_HEIGHT;
    const alpha = player.invulnerable ? 0.45 : 1;
    const x = player.x;
    const y = player.y;
    const isFire = player.element === "fire";

    // Body: a slightly tapered capsule so the silhouette reads as a figure, not a slab.
    graphics.fillStyle(isFire ? 0xf0a06b : 0x94dff3, alpha);
    graphics.fillRoundedRect(x, y + height * 0.28, width, height * 0.72, 4);
    // Head sits above the torso, matching the 22x30 physics body.
    graphics.fillCircle(x + width / 2, y + height * 0.22, width * 0.34);
    // Element accent band across the chest.
    graphics.fillStyle(isFire ? 0xffd0a8 : 0xd6f5ff, alpha);
    graphics.fillRect(x + width * 0.18, y + height * 0.5, width * 0.64, 2);
    // Eyes face the direction of travel.
    graphics.fillStyle(0x16241d, 0.9 * alpha);
    const eyeOffset = width * 0.12 * player.facing;
    graphics.fillCircle(x + width / 2 + eyeOffset, y + height * 0.2, 1.6);
    if (player.local) {
      graphics.lineStyle(1.5, 0xe8f8df, 0.7);
      graphics.strokeRoundedRect(x - 3, y - 3, width + 6, height + 6, 5);
    }
  }

  updatePlayers(players: readonly RenderPlayer[]): void {
    if (!this.lastFrame) return;
    this.draw({ ...this.lastFrame, players });
  }

  destroy(): void {
    this.graphics.destroy();
    this.lastFrame = null;
  }
}
