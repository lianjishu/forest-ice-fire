import Phaser from "phaser";
import { CHARACTER_BODY_HEIGHT, CHARACTER_BODY_WIDTH } from "@forest-ice-fire/shared";
import type { RenderFrame, RenderPlayer } from "./render-state";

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
    graphics.fillStyle(
      player.element === "fire" ? 0xf0a06b : 0x94dff3,
      player.invulnerable ? 0.5 : 1
    );
    graphics.fillRoundedRect(player.x, player.y, CHARACTER_BODY_WIDTH, CHARACTER_BODY_HEIGHT, 5);
    graphics.fillStyle(0xeaf8ef, 0.9);
    graphics.fillCircle(player.x + CHARACTER_BODY_WIDTH / 2, player.y + 9, 4);
    if (player.local) {
      graphics.lineStyle(2, 0xe8f8df, 0.8);
      graphics.strokeRect(
        player.x - 3,
        player.y - 3,
        CHARACTER_BODY_WIDTH + 6,
        CHARACTER_BODY_HEIGHT + 6
      );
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
