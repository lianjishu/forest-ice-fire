import type Phaser from "phaser";
import type { Character, Element } from "@forest-ice-fire/shared";
import { recolorByKeyExcess, recolorExact, type ColorPair, type Rgb } from "./recolor";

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

/** The five poses of the original Kenney player, used by `fire-kenney` and `ice-kenney`. */
export const KENNEY_POSES = ["stand", "walk1", "walk2", "jump", "fall"] as const;
export type KenneyPose = (typeof KENNEY_POSES)[number];
/** Backwards-compatible alias: the classic five poses. */
export const CHARACTER_POSES = KENNEY_POSES;

/**
 * The ten poses option A draws. The art ships sixteen; the unused ones (`duck`, `slide`, `kick`,
 * `back`, `action1`, `action2`) have no event to drive them, so they are not loaded.
 */
export const OPTION_A_POSES = [
  "idle",
  "stand",
  "walk1",
  "walk2",
  "jump",
  "fall",
  "skid",
  "hurt",
  "cheer1",
  "cheer2"
] as const;
export type OptionAPose = (typeof OPTION_A_POSES)[number];

/** The animations baked into the 3D sprite strips, in the order they are loaded. */
export const STRIP_ANIMATIONS = ["idle", "run", "jump", "fall"] as const;
export type StripAnimation = (typeof STRIP_ANIMATIONS)[number];

/** Every pose key any character can ask for. 3D characters use their animation names as poses. */
export type CharacterPose = KenneyPose | OptionAPose | StripAnimation;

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

/** Frame size of every 3D sprite strip, as rendered by the Blender script. */
export const STRIP_FRAME_WIDTH = 256;
export const STRIP_FRAME_HEIGHT = 320;
/** Descriptive aliases used by preview code. */
export const THREE_D_FRAME_WIDTH = STRIP_FRAME_WIDTH;
export const THREE_D_FRAME_HEIGHT = STRIP_FRAME_HEIGHT;
export const THREE_D_ANIMATIONS = STRIP_ANIMATIONS;

export function iceTexture(name: (typeof ICE_TILE_NAMES)[number]): string {
  return ICE_TEXTURE_PREFIX + name;
}

export function forestTexture(name: (typeof FOREST_TILE_NAMES)[number]): string {
  return FOREST_TEXTURE_PREFIX + name;
}

export function fireTexture(name: (typeof FIRE_TILE_NAMES)[number]): string {
  return FIRE_TEXTURE_PREFIX + name;
}

/** The baked texture of one character in one pose, e.g. `char-fire-kenney-stand`. */
export function characterTexture(character: Character, pose: CharacterPose): string {
  return `${CHARACTER_TEXTURE_PREFIX}${character}-${pose}`;
}

/** The unrecoloured source image of a Kenney pose, e.g. `char-src-stand`. */
export function kenneySourceKey(pose: KenneyPose): string {
  return `char-src-${pose}`;
}

/** The unrecoloured source image of an option-A pose, e.g. `char-src-female-idle`. */
export function optionASourceKey(
  character: "fire-female" | "ice-adventurer",
  pose: OptionAPose
): string {
  return `char-src-${OPTION_A_SOURCE[character].folder}-${pose}`;
}

/** The sprite-sheet texture of a 3D animation, e.g. `char-3d-src-fire-idle`. */
export function stripSourceKey(element: Element, animation: StripAnimation): string {
  return `char-3d-src-${element}-${animation}`;
}

/** The JSON cache key holding the strip's metadata (frame count, fps, alignment). */
export function stripMetaKey(element: Element, animation: StripAnimation): string {
  return `char-3d-meta-${element}-${animation}`;
}

/** The Phaser animation key of a 3D character's animation, e.g. `char-fire-3d-idle-anim`. */
export function stripAnimationKey(
  character: "fire-3d" | "ice-3d",
  animation: StripAnimation
): string {
  return `${CHARACTER_TEXTURE_PREFIX}${character}-${animation}-anim`;
}

/** The metadata the Blender renderer writes next to every strip. */
export interface StripMeta {
  readonly frames: number;
  readonly frameWidth: number;
  readonly frameHeight: number;
  readonly fps: number;
  /** Height of the standing character inside one frame, in frame pixels. */
  readonly characterHeightPx: number;
  /** Distance from the bottom edge of the frame to the standing character's feet, in frame pixels. */
  readonly groundPx: number;
  /** Horizontal position of the character's axis inside one frame, in frame pixels. */
  readonly bodyX: number;
  /** How far the leading foot travels across the screen in one run cycle, in frame pixels. */
  readonly footSwingPx: number;
}

/**
 * Read a strip's metadata from the JSON cache, or `null` when it is absent or malformed.
 *
 * The renderer treats a missing strip as "not loaded yet" rather than throwing, so the game still
 * runs (with the other character sets) when a 3D asset fails to download.
 */
export function readStripMeta(scene: Phaser.Scene, key: string): StripMeta | null {
  const data = scene.cache.json.get(key) as Partial<StripMeta> | null | undefined;
  if (!data) return null;
  const fields = [
    "frames",
    "frameWidth",
    "frameHeight",
    "fps",
    "characterHeightPx",
    "groundPx",
    "bodyX",
    "footSwingPx"
  ] as const;
  for (const field of fields) {
    if (typeof data[field] !== "number") return null;
  }
  return {
    frames: data.frames as number,
    frameWidth: data.frameWidth as number,
    frameHeight: data.frameHeight as number,
    fps: data.fps as number,
    characterHeightPx: data.characterHeightPx as number,
    groundPx: data.groundPx as number,
    bodyX: data.bodyX as number,
    footSwingPx: data.footSwingPx as number
  };
}

/** Which character file each option-A role uses, and the garment colours to swap. */
const OPTION_A_SOURCE: Record<
  "fire-female" | "ice-adventurer",
  { folder: "female" | "adventurer"; from: ColorPair; to: ColorPair }
> = {
  "fire-female": {
    folder: "female",
    from: { base: hex("#3498db"), shade: hex("#2e88c4") },
    to: { base: hex("#f0873f"), shade: hex("#c96a2a") }
  },
  "ice-adventurer": {
    folder: "adventurer",
    from: { base: hex("#7e95a3"), shade: hex("#637480") },
    to: { base: hex("#4fc3f7"), shade: hex("#2f8fc4") }
  }
};

/** The poses each character can be asked for. Useful for tests and preview scenes. */
export const POSES_BY_CHARACTER: Record<Character, readonly CharacterPose[]> = {
  "fire-kenney": KENNEY_POSES,
  "ice-kenney": KENNEY_POSES,
  "fire-female": OPTION_A_POSES,
  "ice-adventurer": OPTION_A_POSES,
  "fire-3d": STRIP_ANIMATIONS,
  "ice-3d": STRIP_ANIMATIONS
};

/** Queue the level art for loading. Safe to call from any scene; the loader dedupes by key. */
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
}

/**
 * WebGL `CLAMP_TO_EDGE` (`Phaser.Textures.WrapMode.CLAMP_TO_EDGE`).
 *
 * Kept as a plain literal so this module stays free of a runtime `phaser` import (unit tests load
 * it in Node, where the Phaser bundle expects a browser).
 */
const WRAP_CLAMP_TO_EDGE = 33071;

/**
 * Clamp every level-tile texture to its edges instead of repeating.
 *
 * Phaser uploads power-of-two textures with `REPEAT` wrapping. The 128x128 Redux tiles keep
 * transparent rows under their visible art (`grassHalf_mid.png` is opaque only in rows 0..73)
 * and bright grass-green rows on top. When such a tile is stretched to a platform's 32 px box
 * and the box's bottom edge lands on a certain subpixel row, the bilinear filter on that last
 * pixel row samples past the texture edge and wraps around to the green top row - drawing a
 * faint 1-3 px grass-green line as wide as the platform, detached below it. Clamping the wrap
 * mode keeps the edge sample inside the transparent bottom row, so the line disappears.
 *
 * Call once after the loader has finished (e.g. from `Scene.create`), before building level art.
 */
export function clampTileTextureWrap(scene: Phaser.Scene): void {
  const keys = [
    ...ICE_TILE_NAMES.map(iceTexture),
    ...FOREST_TILE_NAMES.map(forestTexture),
    ...FIRE_TILE_NAMES.map(fireTexture)
  ];
  for (const key of keys) {
    if (!scene.textures.exists(key)) continue;
    scene.textures.get(key).setWrap(WRAP_CLAMP_TO_EDGE, WRAP_CLAMP_TO_EDGE);
  }
}

/** Queue all six characters' source art: Kenney poses, option-A pose sets and 3D strips. */
export function preloadCharacterArt(scene: Phaser.Scene): void {
  for (const pose of KENNEY_POSES) {
    scene.load.image(kenneySourceKey(pose), `/art/characters/${pose}.png`);
  }
  for (const character of ["fire-female", "ice-adventurer"] as const) {
    const { folder } = OPTION_A_SOURCE[character];
    for (const pose of OPTION_A_POSES) {
      scene.load.image(optionASourceKey(character, pose), `/art/characters/${folder}/${pose}.png`);
    }
  }
  for (const element of ["fire", "ice"] as const) {
    const character = element === "fire" ? "fire-3d" : "ice-3d";
    for (const animation of STRIP_ANIMATIONS) {
      const sourceKey = stripSourceKey(element, animation);
      // The strip is re-keyed to the character-pose name in `buildCharacterTextures`, so check
      // both keys before queueing it again when a second scene preloads.
      if (
        !scene.textures.exists(characterTexture(character, animation)) &&
        !scene.textures.exists(sourceKey)
      ) {
        scene.load.spritesheet(sourceKey, `/art/characters/3d/${element}/${animation}.png`, {
          frameWidth: STRIP_FRAME_WIDTH,
          frameHeight: STRIP_FRAME_HEIGHT
        });
      }
      scene.load.json(
        stripMetaKey(element, animation),
        `/art/characters/3d/${element}/${animation}.json`
      );
    }
  }
}

/**
 * Shirt colours in the Kenney character art. Everything else (skin, hair, trousers) is left alone,
 * which is why the sprites are recoloured pixel-by-pixel instead of tinted - `setTint` would wash
 * out the skin as well.
 */
const SHIRT_SWAPS: Record<Element, Record<string, Rgb>> = {
  fire: { "2ecc71": [240, 135, 63], "25a85c": [201, 106, 42] },
  ice: { "2ecc71": [79, 195, 247], "25a85c": [47, 143, 196] }
};

const KENNEY_CHARACTERS: Record<"fire-kenney" | "ice-kenney", Element> = {
  "fire-kenney": "fire",
  "ice-kenney": "ice"
};

/**
 * Bake one recoloured texture per character and pose.
 *
 * Runs once at scene start. The source images stay untouched; the recoloured copies live in the
 * texture manager under `char-<character>-<pose>`. 3D strips are used as they were rendered and
 * instead get their Phaser animations registered here. A texture that failed to load is skipped
 * rather than baked from Phaser's placeholder image.
 */
export function buildCharacterTextures(scene: Phaser.Scene): void {
  for (const character of ["fire-kenney", "ice-kenney"] as const) {
    const element = KENNEY_CHARACTERS[character];
    for (const pose of KENNEY_POSES) {
      const sourceKey = kenneySourceKey(pose);
      if (!scene.textures.exists(sourceKey)) continue;
      const targetKey = characterTexture(character, pose);
      if (scene.textures.exists(targetKey)) continue;
      const canvas = withSourceImage(scene, sourceKey, (source) =>
        recolorExact(source, SHIRT_SWAPS[element])
      );
      if (canvas) scene.textures.addCanvas(targetKey, canvas);
    }
  }

  for (const character of ["fire-female", "ice-adventurer"] as const) {
    const { from, to } = OPTION_A_SOURCE[character];
    for (const pose of OPTION_A_POSES) {
      const sourceKey = optionASourceKey(character, pose);
      if (!scene.textures.exists(sourceKey)) continue;
      const targetKey = characterTexture(character, pose);
      if (scene.textures.exists(targetKey)) continue;
      // `recolorByKeyExcess` moves the anti-aliased edge pixels along with the shirt, so no rim of
      // the source colour is left behind and nothing bleeds into skin, hair or the eyes' whites.
      const canvas = withSourceImage(scene, sourceKey, (source) =>
        recolorByKeyExcess(source, from, to, "blue-over-red")
      );
      if (canvas) scene.textures.addCanvas(targetKey, canvas);
    }
  }

  for (const character of ["fire-3d", "ice-3d"] as const) {
    const element = character === "fire-3d" ? "fire" : "ice";
    for (const animation of STRIP_ANIMATIONS) {
      const sourceKey = stripSourceKey(element, animation);
      const targetKey = characterTexture(character, animation);
      // 3D strips are pre-coloured, so the loaded sprite sheet is simply re-keyed to the
      // character-pose name every other texture uses (`char-fire-3d-idle`). Re-keying keeps the
      // parsed frames instead of uploading the strip a second time.
      if (!scene.textures.exists(targetKey) && scene.textures.exists(sourceKey)) {
        scene.textures.renameTexture(sourceKey, targetKey);
      }
      const key = stripAnimationKey(character, animation);
      if (scene.anims.exists(key) || !scene.textures.exists(targetKey)) continue;
      const meta = readStripMeta(scene, stripMetaKey(element, animation));
      if (!meta) continue;
      scene.anims.create({
        key,
        frames: scene.anims.generateFrameNumbers(targetKey, {
          start: 0,
          end: Math.max(0, meta.frames - 1)
        }),
        frameRate: meta.fps,
        repeat: animation === "idle" || animation === "run" ? -1 : 0
      });
    }
  }
}

/** Run a recolouring helper on a loaded image, returning `null` when the source is unusable. */
function withSourceImage(
  scene: Phaser.Scene,
  sourceKey: string,
  fn: (source: HTMLImageElement | HTMLCanvasElement) => HTMLCanvasElement
): HTMLCanvasElement | null {
  const source = scene.textures.get(sourceKey).getSourceImage();
  if (!(source instanceof HTMLImageElement || source instanceof HTMLCanvasElement)) return null;
  if (!source.width) return null;
  return fn(source);
}

function hex(value: string): Rgb {
  const number = Number.parseInt(value.slice(1), 16);
  return [(number >> 16) & 255, (number >> 8) & 255, number & 255] as const;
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
