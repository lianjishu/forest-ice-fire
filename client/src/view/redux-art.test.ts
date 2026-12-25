import { describe, expect, it, vi } from "vitest";
import type Phaser from "phaser";
import { LEVELS } from "@forest-ice-fire/shared";
import { FIRE_TILE_NAMES, FOREST_TILE_NAMES, fireTexture, forestTexture } from "./art-assets";
import { decorationSpans, overlapsReserved, reservedSpans } from "./ice-art";
import { buildReduxArt } from "./redux-art";

const FOREST = LEVELS.find((level) => level.id === "forest-01")!;
const FIRE = LEVELS.find((level) => level.id === "fire-01")!;

function chainable(
  target: Record<string, unknown>,
  methods: readonly string[]
): Record<string, unknown> {
  for (const method of methods) target[method] = vi.fn(() => target);
  return target;
}

interface RecordedImage {
  key: string;
  x: number;
  y: number;
  width: number;
  height: number;
  tint?: number;
}

/** A scene stub that records every texture key and sprite placement requested by the art builder. */
function recordingScene() {
  const textures: string[] = [];
  const images: RecordedImage[] = [];
  const graphics = () =>
    chainable({} as Record<string, unknown>, [
      "setDepth",
      "setScrollFactor",
      "fillGradientStyle",
      "fillRect",
      "fillStyle",
      "beginPath",
      "moveTo",
      "lineTo",
      "closePath",
      "fillPath",
      "lineStyle",
      "strokePath",
      "fillCircle",
      "fillTriangle",
      "fillEllipse"
    ]);
  const image = (x: number, y: number, key: string) => {
    textures.push(key);
    const recorded: RecordedImage = { key, x, y, width: 0, height: 0 };
    images.push(recorded);
    const stub = chainable({} as Record<string, unknown>, ["setDepth", "setOrigin"]);
    stub.setTint = vi.fn((tint: number) => {
      recorded.tint = tint;
      return stub;
    });
    stub.setDisplaySize = vi.fn((width: number, height: number) => {
      recorded.width = width;
      recorded.height = height;
      return stub;
    });
    return stub;
  };
  const scene = {
    add: { graphics: vi.fn(graphics), image: vi.fn(image) }
  } as unknown as Phaser.Scene;
  return { scene, textures, images };
}

describe("redux level art", () => {
  it("only asks for textures that preloadArt actually loads", () => {
    const preloaded = new Set<string>([
      ...FOREST_TILE_NAMES.map(forestTexture),
      ...FIRE_TILE_NAMES.map(fireTexture)
    ]);
    for (const [level, theme] of [
      [FOREST, "forest"],
      [FIRE, "fire"]
    ] as const) {
      const { scene, textures } = recordingScene();
      buildReduxArt(scene, level, theme);
      const missing = textures.filter((key) => !preloaded.has(key));
      expect(missing).toEqual([]);
    }
  });

  it("draws the forest lava trap with the fire pack's wavy-top lava tile", () => {
    const { scene, textures } = recordingScene();
    buildReduxArt(scene, FOREST, "forest");
    expect(textures).toContain(fireTexture("lavaTop_high"));
    expect(textures).not.toContain("forest-lava");
  });

  it("warms every cool-grey rock and spike sprite in the fire level", () => {
    const { scene, images } = recordingScene();
    buildReduxArt(scene, FIRE, "fire");
    const cool = images.filter(
      (image) => image.key === fireTexture("rock") || image.key === fireTexture("spikes")
    );
    expect(cool.length).toBeGreaterThan(0);
    for (const image of cool) {
      expect(image.tint).toBe(0xffc090);
    }
    // The forest pack scenery is already warm-toned and must stay untinted.
    const { scene: forestScene, images: forestImages } = recordingScene();
    buildReduxArt(forestScene, FOREST, "forest");
    const forestSceneryKeys = new Set<string>(
      (["rock", "bush", "grass", "plantPurple", "mushroomRed", "mushroomBrown"] as const).map(
        forestTexture
      )
    );
    const forestScenery = forestImages.filter((image) => forestSceneryKeys.has(image.key));
    expect(forestScenery.length).toBeGreaterThan(0);
    expect(forestScenery.every((image) => image.tint === undefined)).toBe(true);
  });

  it("sinks the lava pool into a pit cut below the ground rim", () => {
    const { scene, images } = recordingScene();
    buildReduxArt(scene, FOREST, "forest");
    const ground = FOREST.platforms.find((platform) => platform.height >= 48)!;
    const lava = FOREST.hazards.find((hazard) => hazard.kind === "lava")!;
    const tiles = images.filter((image) => image.key === fireTexture("lavaTop_high"));
    expect(tiles.length).toBeGreaterThan(0);
    for (const tile of tiles) {
      const top = tile.y - tile.height / 2;
      const bottom = tile.y + tile.height / 2;
      // The pool starts below the ground rim and goes all the way to the ground floor.
      expect(top).toBeGreaterThan(ground.y);
      expect(top).toBeLessThanOrEqual(ground.y + 8);
      expect(bottom).toBeCloseTo(ground.y + ground.height);
      expect(tile.x - tile.width / 2).toBeGreaterThanOrEqual(lava.x - 0.01);
      expect(tile.x + tile.width / 2).toBeLessThanOrEqual(lava.x + lava.width + 0.01);
    }
  });
});

describe("scenery layout", () => {
  it("reserves every hazard, checkpoint and exit so scenery never buries them", () => {
    const spans = reservedSpans(FOREST);
    for (const hazard of FOREST.hazards) {
      expect(spans).toContainEqual({ x0: hazard.x, x1: hazard.x + hazard.width });
    }
    for (const checkpoint of FOREST.checkpoints) {
      expect(spans).toContainEqual({ x0: checkpoint.x, x1: checkpoint.x + checkpoint.width });
    }
    for (const exit of FOREST.exits) {
      expect(spans).toContainEqual({ x0: exit.x, x1: exit.x + exit.width });
    }
  });

  it("keeps scenery clear of a reserved span by the requested clearance", () => {
    const spans = [{ x0: 1664, x1: 1824 }];
    // A 60 px sprite centred on the hazard edge with a 36 px gap overlaps it.
    expect(overlapsReserved(spans, 1664 - 30 - 20, 60, 36)).toBe(true);
    expect(overlapsReserved(spans, 1664 - 30 - 40, 60, 36)).toBe(false);
    // A smaller clearance allows it closer to a decoration.
    expect(overlapsReserved(spans, 1664 - 30 - 8, 60, 12)).toBe(true);
    expect(overlapsReserved(spans, 1664 - 30 - 15, 60, 12)).toBe(false);
  });

  it("builds decoration footprints from the caller's size table", () => {
    const spans = decorationSpans(FOREST, () => 100);
    expect(spans).toHaveLength(FOREST.decorations.length);
    expect(spans[0]).toEqual({
      x0: FOREST.decorations[0]!.x - 50,
      x1: FOREST.decorations[0]!.x + 50
    });
  });
});
