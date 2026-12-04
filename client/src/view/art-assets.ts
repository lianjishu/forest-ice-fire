import type Phaser from "phaser";

/**
 * Art manifest for the Kenney CC0 packs under `public/art/`.
 *
 * Tiles are 70x70 px; character poses are 80x110 px. See `public/art/README.md` for the licence.
 * The tiles ship as flat vector-style art, so they scale smoothly - they are *not* pixel art and
 * the game deliberately keeps its fractional camera zoom.
 */
export const ICE_TILE_NAMES = [
  "tundraLeft",
  "tundraMid",
  "tundraRight",
  "tundraCenter",
  "tundraHalfLeft",
  "tundraHalfMid",
  "tundraHalfRight",
  "tundraCliffLeft",
  "tundraCliffRight",
  "tundraHillLeft",
  "tundraLedgeLeft",
  "tundraLedgeRight",
  "snowLeft",
  "snowMid",
  "snowRight",
  "snowHillLow",
  "iceBlock",
  "iceBlockHalf",
  "iceWater",
  "iceWaterMid",
  "spikesTop",
  "pineSapling",
  "plant",
  "treeTrunk",
  "treeTop",
  "deadTree",
  "igloo",
  "iglooDoor"
] as const;

export const CHARACTER_POSES = ["stand", "walk1", "walk2", "jump", "fall"] as const;
export type CharacterPose = (typeof CHARACTER_POSES)[number];

/**
 * Platformer Pack Redux tiles, split per theme. 128x128 px.
 *
 * Both themes draw from one pack because the redux Ground/Tiles folders already cover grass,
 * dirt, stone and lava - using a single pack keeps the silhouettes and shading consistent.
 * The lists stay separate because the same file name can exist in both folders with different
 * art (`rock`, `stoneMid`, `sign`), so each theme loads under its own prefix.
 */
export const FOREST_TILE_NAMES = [
  "grassLeft",
  "grassMid",
  "grassRight",
  "grassHalf_mid",
  "dirtMid",
  "stoneMid",
  "bush",
  "plantPurple",
  "rock",
  "mushroomBrown",
  "mushroomRed",
  "grass",
  "sign",
  "background"
] as const;

export const FIRE_TILE_NAMES = [
  "stoneLeft",
  "stoneMid",
  "stoneRight",
  "lava",
  "lavaTop_high",
  "spikes",
  "rock",
  "signExit",
  "background"
] as const;

export const TILE_SIZE = 70;
/** Opaque height of every character pose, used to scale the sprite onto the 30 px physics body. */
export const CHARACTER_ART_HEIGHT = 96;

export const ICE_TEXTURE_PREFIX = "ice-";
export const FOREST_TEXTURE_PREFIX = "forest-";
export const FIRE_TEXTURE_PREFIX = "fire-";
export const CHARACTER_TEXTURE_PREFIX = "char-";

export function iceTexture(name: (typeof ICE_TILE_NAMES)[number]): string {
  return ICE_TEXTURE_PREFIX + name;
}

export function forestTexture(name: (typeof FOREST_TILE_NAMES)[number]): string {
  return FOREST_TEXTURE_PREFIX + name;
}

export function fireTexture(name: (typeof FIRE_TILE_NAMES)[number]): string {
  return FIRE_TEXTURE_PREFIX + name;
}

export function characterTexture(element: "fire" | "ice", pose: CharacterPose): string {
  return `${CHARACTER_TEXTURE_PREFIX}${element}-${pose}`;
}

/** Queue the Kenney art for loading. Safe to call from any scene; the loader dedupes by key. */
export function preloadArt(scene: Phaser.Scene): void {
  for (const name of ICE_TILE_NAMES) {
    scene.load.image(iceTexture(name), `/art/ice/${name}.png`);
  }
  for (const name of FOREST_TILE_NAMES) {
    scene.load.image(forestTexture(name), `/art/forest/${name}.png`);
  }
  for (const name of FIRE_TILE_NAMES) {
    scene.load.image(fireTexture(name), `/art/fire/${name}.png`);
  }
  for (const pose of CHARACTER_POSES) {
    scene.load.image(`char-src-${pose}`, `/art/characters/${pose}.png`);
  }
}

/**
 * Shirt colours in the Kenney character art. Everything else (skin, hair, trousers) is left alone,
 * which is why the sprites are recoloured pixel-by-pixel instead of tinted - `setTint` would wash
 * out the skin as well.
 */
const SHIRT_SWAPS = {
  fire: { "2ecc71": [240, 135, 63], "25a85c": [201, 106, 42] },
  ice: { "2ecc71": [79, 195, 247], "25a85c": [47, 143, 196] }
} as const;

/**
 * Bake one recoloured texture per element and pose.
 *
 * Runs once at scene start. The source images stay untouched; the recoloured copies live in the
 * texture manager under `char-<element>-<pose>`.
 */
export function buildCharacterTextures(scene: Phaser.Scene): void {
  for (const element of ["fire", "ice"] as const) {
    for (const pose of CHARACTER_POSES) {
      const sourceKey = `char-src-${pose}`;
      if (!scene.textures.exists(sourceKey)) continue;
      const targetKey = characterTexture(element, pose);
      if (scene.textures.exists(targetKey)) continue;
      const recoloured = recolorTexture(scene, sourceKey, SHIRT_SWAPS[element]);
      if (recoloured) scene.textures.addCanvas(targetKey, recoloured);
    }
  }
}

function recolorTexture(
  scene: Phaser.Scene,
  sourceKey: string,
  swaps: Record<string, readonly [number, number, number]>
): HTMLCanvasElement | null {
  const source = scene.textures.get(sourceKey).getSourceImage() as HTMLImageElement | null;
  if (!source || !source.width) return null;
  const canvas = document.createElement("canvas");
  canvas.width = source.width;
  canvas.height = source.height;
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.drawImage(source, 0, 0);
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  const pixels = image.data;
  for (let index = 0; index < pixels.length; index += 4) {
    if (pixels[index + 3] === 0) continue;
    const hex = ((pixels[index]! << 16) | (pixels[index + 1]! << 8) | pixels[index + 2]!)
      .toString(16)
      .padStart(6, "0");
    const swap = swaps[hex];
    if (!swap) continue;
    pixels[index] = swap[0];
    pixels[index + 1] = swap[1];
    pixels[index + 2] = swap[2];
  }
  context.putImageData(image, 0, 0);
  return canvas;
}

/** True when the ice textures actually finished loading (guards the room-preview scene). */
export function hasIceTextures(scene: Phaser.Scene): boolean {
  return scene.textures.exists(iceTexture("tundraMid"));
}

/** True when the Redux tiles finished loading for the given theme. */
export function hasReduxTextures(scene: Phaser.Scene, theme: "forest" | "fire"): boolean {
  return theme === "forest"
    ? scene.textures.exists(forestTexture("grassMid"))
    : scene.textures.exists(fireTexture("stoneMid"));
}
