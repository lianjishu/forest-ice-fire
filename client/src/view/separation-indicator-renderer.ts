import type Phaser from "phaser";
import type { SharedCameraState, SharedCameraViewport } from "./shared-camera";

export class SeparationIndicatorRenderer {
  private readonly graphics: Phaser.GameObjects.Graphics;
  private readonly label: Phaser.GameObjects.Text;

  constructor(scene: Phaser.Scene) {
    this.graphics = scene.add.graphics().setScrollFactor(0).setDepth(1000);
    this.label = scene.add
      .text(0, 0, "", {
        fontFamily: "system-ui, sans-serif",
        fontSize: "12px",
        color: "#f4f7ef",
        backgroundColor: "#14251f",
        padding: { x: 6, y: 3 }
      })
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setDepth(1001);
  }

  draw(state: SharedCameraState, _viewport: SharedCameraViewport): void {
    this.graphics.clear();
    const separation = state.separation;
    if (!separation.visible) {
      this.label.setVisible(false);
      return;
    }

    const { directionX, directionY, edgeX, edgeY } = separation;
    const normalX = -directionY;
    const normalY = directionX;
    const tipX = edgeX + directionX * 8;
    const tipY = edgeY + directionY * 8;
    const backX = edgeX - directionX * 7;
    const backY = edgeY - directionY * 7;
    this.graphics.fillStyle(0xf4f7ef, 1);
    this.graphics.fillTriangle(
      tipX,
      tipY,
      backX + normalX * 8,
      backY + normalY * 8,
      backX - normalX * 8,
      backY - normalY * 8
    );
    this.graphics.lineStyle(2, 0xf4f7ef, 0.9);
    this.graphics.strokeCircle(edgeX, edgeY, 14);
    this.label
      .setText(`SEPARATE ${Math.round(separation.distance)} px`)
      .setPosition(edgeX - directionX * 32, edgeY - directionY * 32)
      .setVisible(true);
  }

  destroy(): void {
    this.graphics.destroy();
    this.label.destroy();
  }
}
