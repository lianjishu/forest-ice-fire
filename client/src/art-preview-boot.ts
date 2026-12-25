import Phaser from "phaser";
import { ArtPreviewScene } from "./view/art-preview-scene";

// Dev-only art review entry (client/art-preview.html). It is not a rollup input in the production
// build and never connects to the game server.
const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: "game",
  width: 1280,
  height: 720,
  backgroundColor: "#0b1720",
  scene: [ArtPreviewScene],
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  render: { antialias: true }
});

// Handy from the console: `game.scene.getScene("art-preview")` to poke at the scene by hand.
window.game = game;

// Pass the requested level to the scene through the registry instead of letting the scene read
// `window.location` (keeps the scene testable in Node).
const levelId = new URLSearchParams(window.location.search).get("level");
if (levelId) game.registry.set("previewLevelId", levelId);
