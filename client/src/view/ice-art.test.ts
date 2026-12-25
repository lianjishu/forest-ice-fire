import { describe, expect, it, vi } from "vitest";
import type Phaser from "phaser";
import { LEVELS } from "@forest-ice-fire/shared";
import { FIRE_TILE_NAMES, ICE_TILE_NAMES, fireTexture, iceTexture } from "./art-assets";
import { buildIceArt } from "./ice-art";

const ICE = LEVELS.find((level) => level.id === "ice-cave-01")!;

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
}

interface RecordedGradient {
  top: number;
  bottom: number;
}

/** A scene stub that records every texture key and sprite placement requested by the art builder. */
function recordingScene() {
  const textures: string[] = [];
  const images: RecordedImage[] = [];
  const gradients: RecordedGradient[] = [];
  const graphics = () =>
    chainable(
      {
        fillGradientStyle: vi.fn((topLeft: number, _topRight: number, bottomLeft: number) => {
          gradients.push({ top: topLeft, bottom: bottomLeft });
        })
      } as Record<string, unknown>,
      [
        "setDepth",
        "setScrollFactor",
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
      ]
    );
  const image = (x: number, y: number, key: string) => {
    textures.push(key);
    const recorded: RecordedImage = { key, x, y, width: 0, height: 0 };
    images.push(recorded);
    const stub = chainable({} as Record<string, unknown>, ["setDepth", "setOrigin", "setTint"]);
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
  return { scene, textures, images, gradients };
}

describe("ice level art", () => {
  it("only asks for textures that preloadArt actually loads", () => {
    const preloaded = new Set<string>([
      ...ICE_TILE_NAMES.map(iceTexture),
      ...FIRE_TILE_NAMES.map(fireTexture)
    ]);
    const { scene, textures } = recordingScene();
    buildIceArt(scene, ICE);
    const missing = textures.filter((key) => !preloaded.has(key));
    expect(missing).toEqual([]);
  });

  it("sinks the lava pool into a pit cut below the ground rim", () => {
    const { scene, images } = recordingScene();
    buildIceArt(scene, ICE);
    const ground = ICE.platforms.find((platform) => platform.height >= 48)!;
    const lavaHazards = ICE.hazards.filter((hazard) => hazard.kind === "lava");
    const tiles = images.filter((image) => image.key === fireTexture("lavaTop_high"));
    expect(tiles.length).toBeGreaterThan(0);
    for (const tile of tiles) {
      const top = tile.y - tile.height / 2;
      const bottom = tile.y + tile.height / 2;
      // The pool starts below the ground rim and goes all the way to the ground floor.
      expect(top).toBeGreaterThan(ground.y);
      expect(top).toBeLessThanOrEqual(ground.y + 8);
      expect(bottom).toBeCloseTo(ground.y + ground.height);
      // Every lava tile sits inside one of the lava hazards.
      const inside = lavaHazards.some(
        (hazard) =>
          tile.x - tile.width / 2 >= hazard.x - 0.01 &&
          tile.x + tile.width / 2 <= hazard.x + hazard.width + 0.01
      );
      expect(inside).toBe(true);
    }
  });

  it("draws an ice-water pool for every water hazard", () => {
    const { scene, images } = recordingScene();
    buildIceArt(scene, ICE);
    const waterHazards = ICE.hazards.filter((hazard) => hazard.kind === "water");
    expect(waterHazards.length).toBeGreaterThan(0);
    const waterKeys = new Set([iceTexture("iceWater"), iceTexture("iceWaterMid")]);
    for (const hazard of waterHazards) {
      const inHazard = images.filter(
        (image) =>
          waterKeys.has(image.key) && image.x >= hazard.x && image.x <= hazard.x + hazard.width
      );
      expect(inHazard.length).toBeGreaterThan(0);
    }
  });

  it("never paints a near-black cavity behind the hazard pools", () => {
    const { scene, gradients } = recordingScene();
    buildIceArt(scene, ICE);
    expect(gradients.length).toBeGreaterThan(0);
    for (const gradient of gradients) {
      for (const color of [gradient.top, gradient.bottom]) {
        const maxChannel = Math.max((color >> 16) & 0xff, (color >> 8) & 0xff, color & 0xff);
        // Near-black fills read as an empty hole; every gradient endpoint must stay a recognisable
        // hue (the old cavity floor was 0x061018, max channel 0x18).
        expect(maxChannel).toBeGreaterThanOrEqual(0x30);
      }
    }
  });

  it("composes the ruin as a small igloo rather than a flat full-size igloo square", () => {
    const { scene, images } = recordingScene();
    buildIceArt(scene, ICE);
    // The raw igloo texture is a blank square, so it must not be drawn at all.
    expect(images.some((image) => image.key === iceTexture("igloo"))).toBe(false);
    const doors = images.filter((image) => image.key === iceTexture("iglooDoor"));
    expect(doors.length).toBeGreaterThan(0);
    for (const door of doors) {
      expect(door.width).toBeGreaterThan(0);
      expect(door.width).toBeLessThan(110);
    }
  });
});
