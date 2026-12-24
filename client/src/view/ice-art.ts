import type Phaser from "phaser";
import type { Decoration, Level, Platform } from "@forest-ice-fire/shared";
import { iceTexture } from "./art-assets";

/** Depth bands so the static art always sits behind the dynamic layer and the players. */
export const ART_DEPTH = {
  sky: -30,
  hills: -20,
  platform: -10,
  decoration: -5
} as const;

export interface StaticArt {
  objects: Phaser.GameObjects.GameObject[];
}

/** World-pixel gap kept between scattered scenery and hazards/checkpoints/exits. */
export const SCENERY_CLEARANCE = 36;
/** Smaller gap kept between scattered scenery and the hand-placed decorations. */
export const DECORATION_CLEARANCE = 12;
/** Minimum edge-to-edge gap between two scattered scenery sprites. */
export const SCENERY_SPACING = 18;

export interface ReservedSpan {
  x0: number;
  x1: number;
}

/**
 * Horizontal spans that random scenery must not cover: hazards (so a trap is never buried under
 * a bush), checkpoints and exits (so their frames and labels stay readable).
 */
export function reservedSpans(level: Level): ReservedSpan[] {
  return [
    ...level.checkpoints.map((checkpoint) => ({
      x0: checkpoint.x,
      x1: checkpoint.x + checkpoint.width
    })),
    ...level.exits.map((exit) => ({ x0: exit.x, x1: exit.x + exit.width })),
    ...level.hazards.map((hazard) => ({ x0: hazard.x, x1: hazard.x + hazard.width }))
  ];
}

/** Horizontal footprints of the hand-placed decorations, sized by the caller's theme table. */
export function decorationSpans(
  level: Level,
  sizeOf: (decoration: Decoration) => number
): ReservedSpan[] {
  return level.decorations.map((decoration) => {
    const half = sizeOf(decoration) / 2;
    return { x0: decoration.x - half, x1: decoration.x + half };
  });
}

/** True when a scenery sprite of `size` centred on `px` would crowd any of `spans`. */
export function overlapsReserved(
  spans: readonly ReservedSpan[],
  px: number,
  size: number,
  clearance: number = SCENERY_CLEARANCE
): boolean {
  const half = size / 2;
  return spans.some((span) => px + half > span.x0 - clearance && px - half < span.x1 + clearance);
}

const ICE_SKY_TOP = 0x0e2a3a;
const ICE_SKY_BOTTOM = 0x23516a;
// The hill art is white, so these tints *are* the hill colour. They must sit clearly above the
// sky bottom or the silhouettes disappear into the gradient.
const ICE_HILL_TINT = 0x4b8fae;
const ICE_HILL_TINT_FAR = 0x38748f;
// Snow caps: a desaturated near-white that still sits clearly below the platform snow, so the
// background does not compete with the playable surface for attention.
const ICE_SNOW_NEAR = 0x9dc4d4;
const ICE_SNOW_FAR = 0x6f9fb3;
const ICE_ONE_WAY_TINT = 0xcdefff;

/**
 * Build the static ice-cave artwork: sky gradient, layered hills, tiled platforms, decorations and
 * scattered scenery.
 *
 * Everything here is created once per level and torn down on level change; the per-frame renderer
 * only touches the dynamic layer (gems, checkpoints, exits, players).
 */
export function buildIceArt(scene: Phaser.Scene, level: Level): StaticArt {
  const objects: Phaser.GameObjects.GameObject[] = [];
  const { worldWidth, worldHeight } = level;

  objects.push(buildSky(scene, worldWidth, worldHeight));
  objects.push(...buildHills(scene, worldWidth, worldHeight));
  objects.push(...buildSnowflakes(scene, worldWidth, worldHeight));

  for (const platform of level.platforms) {
    objects.push(...tilePlatform(scene, platform));
  }

  for (const decoration of level.decorations) {
    objects.push(...placeDecoration(scene, decoration));
  }

  objects.push(...scatterScenery(scene, level));

  return { objects };
}

export function destroyStaticArt(art: StaticArt): void {
  for (const object of art.objects) object.destroy();
  art.objects.length = 0;
}

function buildSky(
  scene: Phaser.Scene,
  worldWidth: number,
  worldHeight: number
): Phaser.GameObjects.Graphics {
  // `fillGradientStyle` is WebGL-only; on a canvas renderer it degrades to a flat fill, which is
  // still acceptable.
  const sky = scene.add.graphics().setDepth(ART_DEPTH.sky);
  sky.fillGradientStyle(ICE_SKY_TOP, ICE_SKY_TOP, ICE_SKY_BOTTOM, ICE_SKY_BOTTOM, 1);
  sky.fillRect(0, 0, worldWidth, worldHeight);
  return sky;
}

interface Peak {
  /** Left edge of the mountain foot. */
  x: number;
  width: number;
  baseY: number;
  height: number;
}

/**
 * Mountain outline as [fraction of width, fraction of height] pairs, from the left foot over the
 * summit to the right foot. The shoulders break the straight triangle edges.
 */
const MOUNTAIN_PROFILE: readonly (readonly [number, number])[] = [
  [0, 0],
  [0.34, 0.52],
  [0.46, 0.78],
  [0.5, 1],
  [0.6, 0.72],
  [0.72, 0.44],
  [1, 0]
];

/**
 * Where the mountain outline sits at a given height fraction.
 *
 * Walks the actual `MOUNTAIN_PROFILE` polyline instead of assuming a straight slope: the profile
 * has shoulders, so a straight-line interpolation lands outside the silhouette and the snow cap
 * pokes out past the mountain.
 */
function xAtHeight(peak: Peak, heightFraction: number, side: -1 | 1): number {
  const summitIndex = MOUNTAIN_PROFILE.findIndex(([, y]) => y === 1);
  const points =
    side < 0
      ? MOUNTAIN_PROFILE.slice(0, summitIndex + 1)
      : MOUNTAIN_PROFILE.slice(summitIndex).reverse();
  for (let index = 1; index < points.length; index += 1) {
    const [ax, ay] = points[index - 1]!;
    const [bx, by] = points[index]!;
    if (heightFraction >= Math.min(ay, by) && heightFraction <= Math.max(ay, by)) {
      const span = by - ay;
      const t = span === 0 ? 0 : (heightFraction - ay) / span;
      return peak.x + peak.width * (ax + (bx - ax) * t);
    }
  }
  const [lastX] = points[points.length - 1]!;
  return peak.x + peak.width * lastX;
}

/**
 * Two parallax bands of mountain silhouettes drawn with Graphics.
 *
 * The Kenney hill tiles are only 10-16 px tall arcs, so scaling them up thickens the arc instead of
 * making a mountain. Drawing the ridge directly gives full control over height, and keeps the art
 * consistent with the flat vector look of the tiles.
 *
 * Each mountain is drawn as a polyline with shoulders (foot -> shoulder -> summit -> shoulder ->
 * foot) rather than a bare triangle, and gets a jagged snow cap. Bare triangles read as geometric
 * placeholders; the shoulders and snow line are what make the band look like a mountain range.
 */
function buildHills(
  scene: Phaser.Scene,
  worldWidth: number,
  worldHeight: number
): Phaser.GameObjects.GameObject[] {
  const objects: Phaser.GameObjects.GameObject[] = [];
  const bands = [
    {
      color: ICE_HILL_TINT_FAR,
      snow: ICE_SNOW_FAR,
      base: worldHeight - 130,
      peak: 150,
      step: 260,
      scroll: 0.18,
      seed: 11
    },
    {
      color: ICE_HILL_TINT,
      snow: ICE_SNOW_NEAR,
      base: worldHeight - 60,
      peak: 105,
      step: 210,
      scroll: 0.34,
      seed: 29
    }
  ];

  for (const band of bands) {
    // Parallax horizontally only: the camera scrolls 270 px vertically (zoom 1.2 on a 720 px
    // world), so a scrollFactorY below 1 slides the hills out of the viewport entirely.
    const graphics = scene.add.graphics().setDepth(ART_DEPTH.hills).setScrollFactor(band.scroll, 1);
    let seed = band.seed;
    const next = (): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };

    const peaks: Peak[] = [];
    let x = -200;
    while (x < worldWidth + 400) {
      const width = band.step * (0.75 + next() * 0.5);
      peaks.push({
        x,
        width,
        baseY: band.base + (next() - 0.5) * 10,
        height: band.peak * (0.6 + next() * 0.4)
      });
      x += width;
    }

    // Body: one closed polygon across the whole ridge.
    graphics.fillStyle(band.color, 1);
    graphics.beginPath();
    graphics.moveTo(peaks[0]!.x, worldHeight);
    for (const peak of peaks) {
      for (const [fx, fy] of MOUNTAIN_PROFILE) {
        graphics.lineTo(peak.x + peak.width * fx, peak.baseY - peak.height * fy);
      }
    }
    graphics.lineTo(worldWidth + 400, worldHeight);
    graphics.closePath();
    graphics.fillPath();

    // Snow caps: the polygon is built from points *on the mountain slopes* at the snow-line
    // height, so it can never stick out past the silhouette. A fixed-width cap floats above the
    // summit as a detached arrow, because the mountain is narrowest exactly where the cap is.
    graphics.fillStyle(band.snow, 1);
    for (const peak of peaks) {
      // 0.5 sits below the first shoulder (0.52), so both cap corners are on the straight lower
      // flanks and the cap cannot poke out past the silhouette.
      const snowLine = 0.5;
      const snowY = peak.baseY - peak.height * snowLine;
      const leftX = xAtHeight(peak, snowLine, -1);
      const rightX = xAtHeight(peak, snowLine, 1);
      const summitX = peak.x + peak.width * 0.5;
      const summitY = peak.baseY - peak.height;
      graphics.beginPath();
      graphics.moveTo(summitX, summitY);
      // Right edge follows the mountain outline up to the summit, then back down the left.
      graphics.lineTo(rightX, snowY);
      // Zigzag along the snow line for a broken, snow-drift edge.
      const steps = 4;
      for (let step = 1; step < steps; step += 1) {
        const t = 1 - step / steps;
        const x = leftX + (rightX - leftX) * t;
        const dip = (step % 2 === 0 ? 0.1 : 0.01) * peak.height;
        graphics.lineTo(x, snowY + dip);
      }
      graphics.lineTo(leftX, snowY);
      graphics.closePath();
      graphics.fillPath();
    }

    objects.push(graphics);
  }
  return objects;
}

/** Static sparkle points that suggest drifting snow without a particle system. */
function buildSnowflakes(
  scene: Phaser.Scene,
  worldWidth: number,
  worldHeight: number
): Phaser.GameObjects.GameObject[] {
  const graphics = scene.add
    .graphics()
    .setDepth(ART_DEPTH.hills + 1)
    .setScrollFactor(0.5, 1);
  let seed = 20261203;
  const next = (): number => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  for (let index = 0; index < 220; index += 1) {
    const x = next() * worldWidth;
    const y = next() * (worldHeight - 80);
    const radius = 0.7 + next() * 1.3;
    graphics.fillStyle(0xdff4ff, 0.12 + next() * 0.35);
    graphics.fillCircle(x, y, radius);
  }
  return [graphics];
}

/**
 * Tile a platform with the Kenney tundra blocks.
 *
 * Tiles are square, so a 32 px step gets 32x32 blocks and the 64 px ground gets 64x64 ones. The
 * first and last tile use the rounded left/right variants; the middle repeats. One-way platforms
 * are tinted lighter and capped with a snow strip so they read as "jump through from below".
 */
function tilePlatform(scene: Phaser.Scene, platform: Platform): Phaser.GameObjects.GameObject[] {
  const objects: Phaser.GameObjects.GameObject[] = [];
  const tileSize = Math.min(platform.height, platform.width);
  const count = Math.max(1, Math.round(platform.width / tileSize));
  const cellWidth = platform.width / count;
  const oneWay = platform.oneWay;

  for (let index = 0; index < count; index += 1) {
    const name =
      count === 1
        ? "tundraMid"
        : index === 0
          ? "tundraLeft"
          : index === count - 1
            ? "tundraRight"
            : "tundraMid";
    const tile = scene.add
      .image(
        platform.x + cellWidth * (index + 0.5),
        platform.y + platform.height / 2,
        iceTexture(name)
      )
      .setDisplaySize(cellWidth, platform.height)
      .setDepth(ART_DEPTH.platform);
    if (oneWay) tile.setTint(ICE_ONE_WAY_TINT);
    objects.push(tile);
  }

  // Snow cap: the thin snow strip asset sits on the top edge of every platform.
  const cap = scene.add
    .image(platform.x, platform.y, iceTexture("snowMid"))
    .setOrigin(0, 0)
    .setDisplaySize(platform.width, Math.max(6, platform.height * 0.16))
    .setDepth(ART_DEPTH.platform + 0.1);
  objects.push(cap);

  // Icicles under floating platforms sell the "cave ceiling" read.
  if (platform.height <= 40 && platform.width > 100) {
    const icicles = scene.add.graphics().setDepth(ART_DEPTH.platform + 0.2);
    const count = Math.floor(platform.width / 46);
    for (let index = 0; index < count; index += 1) {
      const x = platform.x + 22 + index * (platform.width / count);
      const length = 8 + ((index * 7) % 11);
      icicles.fillStyle(0xbfeaff, 0.7);
      icicles.fillTriangle(
        x - 4,
        platform.y + platform.height,
        x + 4,
        platform.y + platform.height,
        x,
        platform.y + platform.height + length
      );
    }
    objects.push(icicles);
  }

  return objects;
}

const DECORATION_SCALE: Record<
  Decoration["kind"],
  { texture: string; size: number; tint?: number }
> = {
  crystal: { texture: "iceBlock", size: 44, tint: 0x8fe6ff },
  ruin: { texture: "igloo", size: 132 },
  // `deadTree` is already ice-blue, unlike the warm green pines, so it needs no tint. Tinting a
  // green sprite blue only darkens it - multiply tint cannot shift hue.
  tree: { texture: "deadTree", size: 120 },
  rock: { texture: "iceBlock", size: 34, tint: 0xb9cfd8 },
  torch: { texture: "iceBlock", size: 30, tint: 0xffb066 }
};

function placeDecoration(
  scene: Phaser.Scene,
  decoration: Decoration
): Phaser.GameObjects.GameObject[] {
  const spec = DECORATION_SCALE[decoration.kind];
  if (!spec) return [];
  const size = spec.size * decoration.scale;
  const image = scene.add
    .image(decoration.x, decoration.y, iceTexture(spec.texture as never))
    .setOrigin(0.5, 1)
    .setDisplaySize(size, size)
    .setDepth(ART_DEPTH.decoration);
  if (spec.tint !== undefined) image.setTint(spec.tint);
  return [image];
}

/**
 * Add scenery the level data does not describe: pine clusters along the ground and small rocks on
 * ledges. Deterministic (seeded) so the level looks identical on every client and reload.
 */
function scatterScenery(scene: Phaser.Scene, level: Level): Phaser.GameObjects.GameObject[] {
  const objects: Phaser.GameObjects.GameObject[] = [];
  const ground = level.platforms.find((platform) => platform.height >= 48);
  if (!ground) return objects;
  const groundTop = ground.y;
  const reserved = reservedSpans(level);
  const decorations = decorationSpans(level, (decoration) => {
    const entry = DECORATION_SCALE[decoration.kind];
    return entry ? entry.size * decoration.scale : 0;
  });

  let seed = 7717;
  const next = (): number => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };

  let lastRight = Number.NEGATIVE_INFINITY;
  for (let x = 140; x < level.worldWidth - 120; x += 130) {
    if (next() > 0.65) continue;
    const px = Math.round(x + next() * 80);
    const kind = next() > 0.72 ? "rock" : "tree";
    const spec = DECORATION_SCALE[kind];
    const size = spec.size * (0.7 + next() * 0.5);
    const half = size / 2;
    if (px - half < lastRight + SCENERY_SPACING) continue;
    if (overlapsReserved(reserved, px, size)) continue;
    if (overlapsReserved(decorations, px, size, DECORATION_CLEARANCE)) continue;
    lastRight = px + half;
    const image = scene.add
      .image(px, groundTop, iceTexture(spec.texture as never))
      .setOrigin(0.5, 1)
      .setDisplaySize(size, size)
      .setDepth(ART_DEPTH.decoration);
    if (spec.tint !== undefined) image.setTint(spec.tint);
    objects.push(image);
  }
  return objects;
}
