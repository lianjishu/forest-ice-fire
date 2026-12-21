import Phaser from "phaser";

/**
 * The lobby no longer paints anything: the canvas is kept so the game never has to be
 * rebuilt, but the homepage draws its own ridge backdrop in the DOM instead.
 */
export class LobbyScene extends Phaser.Scene {
  constructor() {
    super("lobby");
  }

  create(): void {}
}
