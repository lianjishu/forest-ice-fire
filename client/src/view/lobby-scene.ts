import Phaser from "phaser";

export class LobbyScene extends Phaser.Scene {
  constructor() {
    super("lobby");
  }

  create(): void {
    this.cameras.main.setBackgroundColor("#0c2019");
    const graphics = this.add.graphics();
    graphics.fillStyle(0x244c39, 0.35);
    for (let index = 0; index < 9; index += 1) {
      const x = index * 130 - 30;
      graphics.fillTriangle(x, 540, x + 80, 120 + (index % 3) * 70, x + 160, 540);
    }
    graphics.fillStyle(0x6b9c75, 0.18);
    graphics.fillCircle(760, 100, 180);
    this.add
      .text(70, 225, "FOREST", {
        fontFamily: "Georgia, serif",
        fontSize: "86px",
        color: "#244d39"
      })
      .setAlpha(0.45);
    this.add
      .text(70, 310, "ICE / FIRE", {
        fontFamily: "Georgia, serif",
        fontSize: "86px",
        color: "#2c5a50"
      })
      .setAlpha(0.4);
  }
}
