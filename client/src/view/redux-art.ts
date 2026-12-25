import type Phaser from "phaser";
import type { Decoration, Level, Platform } from "@forest-ice-fire/shared";
import {
  fireTexture,
  forestTexture,
  type FIRE_TILE_NAMES,
  type FOREST_TILE_NAMES
} from "./art-assets";
import {
  ART_DEPTH,
  DECORATION_CLEARANCE,
  SCENERY_SPACING,
  decorationSpans,
  overlapsReserved,
  reservedSpans,
  type StaticArt
} from "./ice-art";

type ReduxTheme = "forest" | "fire";

interface ThemeSpec {
  /** Returns the texture key for a tile name in this theme. */
  texture: (name: string) => string;
  /** Left / middle / right ground tiles. */
  ground: readonly [string, string, string];
  /** Half-height tile for 32 px steps, or null when the theme has none. */
  halfGround: string | null;
  /** Tint applied to one-way platforms so they read as "jump through from below". */
  oneWayTint: number;
  /** Optional base tint for every ground tile, used to re-colour the shared stone tiles. */
  groundTint?: number;
  /** Sky gradient top and bottom. */
  skyTop: number;
  skyBottom: number;
  /** Parallax band colours, far to near. */
  ridgeColors: readonly number[];
  /** Snow/ash cap colour drawn along each ridge crest. */
  ridgeCap: number;
  /** Decoration sprite per level decoration kind. */
  decorations: Record<Decoration["kind"], { texture: string; size: number; tint?: number }>;
  /** Scenery scattered along the ground. */
  scenery: readonly string[];
  /**
   * Texture for lava pools. The forest pack ships no lava tile, so both themes use the fire
   * pack's wavy-top surface, whose transparent top edge lets the pit cavity show above the waves.
   */
  lavaTexture: string;
  /** Colour of the cut soil faces on a pit wall, and the cap colour along their top edge. */
  pitSoil: number;
  pitCap: number;
  /** Hazard fill colours by kind. */
  hazard: Record<"lava" | "water" | "spikes", number>;
  /**
   * Warm tint for scattered scenery. The fire pack ships its `rock`/`spikes` tiles in a cool blue
   * grey (main colour #aacccc), which reads as ice blocks on a scorched map; the ground tiles get
   * the same kind of correction through `groundTint`, so scenery needs its own.
   */
  sceneryTint?: number;
  seed: number;
}

const THEMES: Record<ReduxTheme, ThemeSpec> = {
  forest: {
    texture: (name) => forestTexture(name as (typeof FOREST_TILE_NAMES)[number]),
    ground: ["grassLeft", "grassMid", "grassRight"],
    halfGround: "grassHalf_mid",
    oneWayTint: 0xd8f5b8,
    skyTop: 0x7fc9d9,
    skyBottom: 0xc9ebd4,
    ridgeColors: [0x4e7f5c, 0x376b4a, 0x24503a],
    ridgeCap: 0x8fd06a,
    decorations: {
      tree: { texture: "bush", size: 128 },
      rock: { texture: "rock", size: 54 },
      crystal: { texture: "plantPurple", size: 52 },
      ruin: { texture: "mushroomBrown", size: 56 },
      torch: { texture: "mushroomRed", size: 40 }
    },
    scenery: ["bush", "grass", "plantPurple", "mushroomRed"],
    lavaTexture: fireTexture("lavaTop_high"),
    pitSoil: 0x9a7048,
    pitCap: 0x6cb716,
    hazard: { lava: 0xe36f3d, water: 0x3f9dcc, spikes: 0xb9c6cc },
    seed: 4242
  },
  fire: {
    texture: (name) => fireTexture(name as (typeof FIRE_TILE_NAMES)[number]),
    ground: ["stoneLeft", "stoneMid", "stoneRight"],
    halfGround: null,
    oneWayTint: 0xe8c0a0,
    // Warm the pale stone down so the platforms read as scorched rock rather than ice.
    groundTint: 0x8a6a5c,
    skyTop: 0x2a1114,
    skyBottom: 0x6b2a1c,
    ridgeColors: [0x4a1f1a, 0x61291f, 0x7d3826],
    ridgeCap: 0xd4562e,
    decorations: {
      torch: { texture: "lava", size: 34 },
      rock: { texture: "rock", size: 50 },
      ruin: { texture: "signExit", size: 64 },
      crystal: { texture: "spikes", size: 40 },
      tree: { texture: "spikes", size: 46 }
    },
    scenery: ["spikes", "rock"],
    lavaTexture: fireTexture("lavaTop_high"),
    pitSoil: 0x55443c,
    pitCap: 0x6b574c,
    hazard: { lava: 0xf07a2c, water: 0x3f6f9d, spikes: 0xc9d4da },
    // Bake the cool grey out of the pack's rock/spikes tiles so the scattered scenery reads as
    // sun-scorched stone instead of ice blocks.
    sceneryTint: 0xffc090,
    seed: 9091
  }
};

/** Build the static artwork for a Redux-theme level (forest or fire). */
export function buildReduxArt(scene: Phaser.Scene, level: Level, theme: ReduxTheme): StaticArt {
  const spec = THEMES[theme];
  const objects: Phaser.GameObjects.GameObject[] = [];
  const { worldWidth, worldHeight } = level;

  objects.push(buildSky(scene, spec, worldWidth, worldHeight));
  objects.push(...buildRidges(scene, spec, worldWidth, worldHeight));
  objects.push(...buildSnow(scene, spec, worldWidth, worldHeight));

  for (const platform of level.platforms) {
    objects.push(...tilePlatform(scene, spec, platform));
  }
  const ground = level.platforms.find((platform) => platform.height >= 48);
  for (const hazard of level.hazards) {
    objects.push(...buildHazard(scene, spec, hazard, ground));
  }
  for (const decoration of level.decorations) {
    objects.push(...placeDecoration(scene, spec, decoration));
  }
  objects.push(...scatterScenery(scene, spec, level));

  return { objects };
}

function buildSky(
  scene: Phaser.Scene,
  spec: ThemeSpec,
  worldWidth: number,
  worldHeight: number
): Phaser.GameObjects.Graphics {
  const sky = scene.add.graphics().setDepth(ART_DEPTH.sky);
  sky.fillGradientStyle(spec.skyTop, spec.skyTop, spec.skyBottom, spec.skyBottom, 1);
  sky.fillRect(0, 0, worldWidth, worldHeight);
  return sky;
}

/**
 * Three parallax bands of rolling ridges.
 *
 * Drawn with Graphics rather than the pack's hill tiles: the tiles are square blocks meant to be
 * assembled, and a hand-drawn polyline gives a continuous horizon at any level width.
 */
function buildRidges(
  scene: Phaser.Scene,
  spec: ThemeSpec,
  worldWidth: number,
  worldHeight: number
): Phaser.GameObjects.GameObject[] {
  const objects: Phaser.GameObjects.GameObject[] = [];
  const scrolls = [0.15, 0.28, 0.45];
  spec.ridgeColors.forEach((color, index) => {
    const graphics = scene.add
      .graphics()
      .setDepth(ART_DEPTH.hills + index * 0.1)
      // Horizontal parallax only - a scrollFactorY below 1 pushes the ridge out of view once the
      // camera scrolls down to the ground.
      .setScrollFactor(scrolls[index]!, 1);
    const baseY = worldHeight - 180 + index * 60;
    const amplitude = 90 - index * 22;
    const wavelength = 520 - index * 90;
    graphics.fillStyle(color, 1);
    graphics.beginPath();
    graphics.moveTo(-200, worldHeight);
    for (let x = -200; x <= worldWidth + 400; x += 20) {
      const y =
        baseY - amplitude * (0.6 + 0.4 * Math.sin((x / wavelength) * Math.PI * 2 + index * 1.7));
      graphics.lineTo(x, y);
    }
    graphics.lineTo(worldWidth + 400, worldHeight);
    graphics.closePath();
    graphics.fillPath();

    // A lighter crest line keeps the bands from merging into one mass.
    graphics.lineStyle(3, spec.ridgeCap, 0.35);
    graphics.beginPath();
    for (let x = -200; x <= worldWidth + 400; x += 20) {
      const y =
        baseY - amplitude * (0.6 + 0.4 * Math.sin((x / wavelength) * Math.PI * 2 + index * 1.7));
      if (x === -200) graphics.moveTo(x, y);
      else graphics.lineTo(x, y);
    }
    graphics.strokePath();

    objects.push(graphics);
  });
  return objects;
}

/** Drifting motes: pollen in the forest, embers in the fire level. */
function buildSnow(
  scene: Phaser.Scene,
  spec: ThemeSpec,
  worldWidth: number,
  worldHeight: number
): Phaser.GameObjects.GameObject[] {
  const graphics = scene.add
    .graphics()
    .setDepth(ART_DEPTH.hills + 0.5)
    .setScrollFactor(0.6, 1);
  let seed = spec.seed;
  const next = (): number => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  for (let index = 0; index < 180; index += 1) {
    graphics.fillStyle(spec.ridgeCap, 0.1 + next() * 0.3);
    graphics.fillCircle(next() * worldWidth, next() * (worldHeight - 100), 0.8 + next() * 1.6);
  }
  return [graphics];
}

/**
 * Tile a platform with the theme's ground blocks.
 *
 * The Redux tiles are square with rounded corners on the outer variants, so short steps use the
 * half-height tile when the theme has one and the ground tiles are stretched otherwise.
 */
function tilePlatform(
  scene: Phaser.Scene,
  spec: ThemeSpec,
  platform: Platform
): Phaser.GameObjects.GameObject[] {
  const objects: Phaser.GameObjects.GameObject[] = [];
  const [left, mid, right] = spec.ground;
  const isStep = platform.height <= 40;
  const tileName = (index: number, count: number): string => {
    if (isStep && spec.halfGround) return spec.halfGround;
    if (count === 1) return mid;
    if (index === 0) return left;
    if (index === count - 1) return right;
    return mid;
  };

  const cellWidth = Math.min(platform.width, platform.height >= 48 ? 128 : 96);
  const count = Math.max(1, Math.round(platform.width / cellWidth));
  const width = platform.width / count;

  for (let index = 0; index < count; index += 1) {
    const image = scene.add
      .image(
        platform.x + width * (index + 0.5),
        platform.y + platform.height / 2,
        spec.texture(tileName(index, count))
      )
      .setDisplaySize(width, platform.height)
      .setDepth(ART_DEPTH.platform);
    if (platform.oneWay) image.setTint(spec.oneWayTint);
    else if (spec.groundTint !== undefined) image.setTint(spec.groundTint);
    objects.push(image);
  }
  return objects;
}

/** How far the pool surface sits below the ground rim, in world pixels. */
const PIT_SURFACE_INSET = 4;
/** Width of the cut soil faces on both sides of a pit. */
const PIT_WALL = 5;
/** Height of the grass cap on top of those cut faces. */
const PIT_GRASS_CAP = 12;

function buildHazard(
  scene: Phaser.Scene,
  spec: ThemeSpec,
  hazard: Level["hazards"][number],
  ground: Platform | undefined
): Phaser.GameObjects.GameObject[] {
  // Hazards sit on the ground line, so dig a pit into the ground strip and put the pool inside
  // it. The collision band (hazard.y..y+height) is untouched: only the artwork moves below the
  // rim, which keeps the fire player wading across the pit at ground level.
  if (ground && hazard.y + hazard.height >= ground.y - 1) {
    return buildPitHazard(scene, spec, hazard, ground);
  }
  // Fallback for a hazard that does not rest on the ground: draw it as its own band.
  const graphics = scene.add.graphics().setDepth(ART_DEPTH.platform + 0.3);
  const color = spec.hazard[hazard.kind] ?? spec.hazard.water;
  graphics.fillStyle(color, 0.85);
  graphics.fillRect(hazard.x, hazard.y, hazard.width, hazard.height);
  graphics.fillStyle(0xffffff, 0.25);
  graphics.fillRect(hazard.x, hazard.y, hazard.width, 2);
  return [graphics];
}

/**
 * Cut a pit into the ground strip at the hazard's span and fill it with lava or water.
 *
 * Layering: the ground tiles sit at `ART_DEPTH.platform`; the dark cavity and its cut walls go
 * just above them, and the pool content goes above the cavity.
 */
function buildPitHazard(
  scene: Phaser.Scene,
  spec: ThemeSpec,
  hazard: Level["hazards"][number],
  ground: Platform
): Phaser.GameObjects.GameObject[] {
  const objects: Phaser.GameObjects.GameObject[] = [];
  const x = hazard.x;
  const width = hazard.width;
  const top = ground.y;
  const bottom = ground.y + ground.height;
  const height = bottom - top;
  const surfaceY = top + PIT_SURFACE_INSET;

  // Dark cavity behind the pool, fading from soil brown at the rim to near-black below.
  const pit = scene.add.graphics().setDepth(ART_DEPTH.platform + 0.1);
  pit.fillGradientStyle(0x2a1a12, 0x2a1a12, 0x0f0906, 0x0f0906, 1);
  pit.fillRect(x, top, width, height);
  // Cut soil faces on both sides, each with its surface cap and a dark inner shadow.
  pit.fillStyle(spec.pitSoil, 1);
  pit.fillRect(x, top, PIT_WALL, height);
  pit.fillRect(x + width - PIT_WALL, top, PIT_WALL, height);
  pit.fillStyle(spec.pitCap, 1);
  pit.fillRect(x, top, PIT_WALL, PIT_GRASS_CAP);
  pit.fillRect(x + width - PIT_WALL, top, PIT_WALL, PIT_GRASS_CAP);
  pit.fillStyle(0x120b08, 0.85);
  pit.fillRect(x + PIT_WALL, top, 2, height);
  pit.fillRect(x + width - PIT_WALL - 2, top, 2, height);
  objects.push(pit);

  if (hazard.kind === "lava") {
    // Wavy-top lava tiles fill the pit from just below the rim to the ground floor.
    const cell = 48;
    const count = Math.max(1, Math.round(width / cell));
    const cellWidth = width / count;
    const lavaHeight = bottom - surfaceY;
    for (let index = 0; index < count; index += 1) {
      objects.push(
        scene.add
          .image(x + cellWidth * (index + 0.5), surfaceY + lavaHeight / 2, spec.lavaTexture)
          .setDisplaySize(cellWidth, lavaHeight)
          .setDepth(ART_DEPTH.platform + 0.3)
      );
    }
    return objects;
  }

  // Water pool: flat body with a bright meniscus line and a darker bottom for depth.
  const innerX = x + PIT_WALL + 2;
  const innerWidth = width - (PIT_WALL + 2) * 2;
  const water = scene.add.graphics().setDepth(ART_DEPTH.platform + 0.3);
  const color = spec.hazard[hazard.kind] ?? spec.hazard.water;
  water.fillStyle(color, 0.92);
  water.fillRect(innerX, surfaceY, innerWidth, bottom - surfaceY);
  water.fillStyle(0xffffff, 0.35);
  water.fillRect(innerX, surfaceY, innerWidth, 2);
  water.fillStyle(0x000000, 0.2);
  water.fillRect(innerX, bottom - 14, innerWidth, 14);
  objects.push(water);
  return objects;
}

function placeDecoration(
  scene: Phaser.Scene,
  spec: ThemeSpec,
  decoration: Decoration
): Phaser.GameObjects.GameObject[] {
  const entry = spec.decorations[decoration.kind];
  if (!entry) return [];
  const size = entry.size * decoration.scale;
  const image = scene.add
    .image(decoration.x, decoration.y, spec.texture(entry.texture))
    .setOrigin(0.5, 1)
    .setDisplaySize(size, size)
    .setDepth(ART_DEPTH.decoration);
  if (entry.tint !== undefined) image.setTint(entry.tint);
  else if (spec.sceneryTint !== undefined) image.setTint(spec.sceneryTint);
  return [image];
}

/** Deterministic ground scenery so every client sees the same level. */
function scatterScenery(
  scene: Phaser.Scene,
  spec: ThemeSpec,
  level: Level
): Phaser.GameObjects.GameObject[] {
  const objects: Phaser.GameObjects.GameObject[] = [];
  const ground = level.platforms.find((platform) => platform.height >= 48);
  if (!ground) return objects;
  const reserved = reservedSpans(level);
  const decorations = decorationSpans(level, (decoration) => {
    const entry = spec.decorations[decoration.kind];
    return entry ? entry.size * decoration.scale : 0;
  });

  let seed = spec.seed + 7;
  const next = (): number => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };

  let lastRight = Number.NEGATIVE_INFINITY;
  for (let x = 140; x < level.worldWidth - 120; x += 150) {
    const roll = next();
    const px = Math.round(x + (next() * 2 - 1) * 30);
    const name = spec.scenery[Math.floor(next() * spec.scenery.length)]!;
    const size = 30 + next() * 36;
    if (roll < 0.15) continue;
    const half = size / 2;
    if (px - half < lastRight + SCENERY_SPACING) continue;
    if (overlapsReserved(reserved, px, size)) continue;
    if (overlapsReserved(decorations, px, size, DECORATION_CLEARANCE)) continue;
    lastRight = px + half;
    const sprite = scene.add
      .image(px, ground.y, spec.texture(name))
      .setOrigin(0.5, 1)
      .setDisplaySize(size, size)
      .setDepth(ART_DEPTH.decoration);
    if (spec.sceneryTint !== undefined) sprite.setTint(spec.sceneryTint);
    objects.push(sprite);
  }
  return objects;
}
