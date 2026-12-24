import { describe, expect, it, vi } from "vitest";
import type Phaser from "phaser";
import { CHARACTERS, elementForCharacter, type Character } from "@forest-ice-fire/shared";
import {
  CHARACTER_POSES,
  CHARACTER_TEXTURE_PREFIX,
  FOREST_TILE_NAMES,
  KENNEY_POSES,
  OPTION_A_POSES,
  POSES_BY_CHARACTER,
  STRIP_ANIMATIONS,
  STRIP_FRAME_HEIGHT,
  STRIP_FRAME_WIDTH,
  characterTexture,
  clampTileTextureWrap,
  forestTexture,
  iceTexture,
  kenneySourceKey,
  optionASourceKey,
  readStripMeta,
  stripAnimationKey,
  stripMetaKey,
  stripSourceKey
} from "./art-assets";

function sceneWithMeta(value: unknown): Phaser.Scene {
  return { cache: { json: { get: () => value } } } as unknown as Phaser.Scene;
}

describe("character art manifest", () => {
  it("names each character's textures by character and pose", () => {
    expect(CHARACTER_TEXTURE_PREFIX).toBe("char-");
    expect(characterTexture("fire-kenney", "stand")).toBe("char-fire-kenney-stand");
    expect(characterTexture("ice-kenney", "walk2")).toBe("char-ice-kenney-walk2");
    expect(characterTexture("fire-female", "idle")).toBe("char-fire-female-idle");
    expect(characterTexture("ice-adventurer", "cheer2")).toBe("char-ice-adventurer-cheer2");
    expect(characterTexture("fire-3d", "idle")).toBe("char-fire-3d-idle");
    expect(characterTexture("ice-3d", "run")).toBe("char-ice-3d-run");
  });

  it("gives every character a distinct texture key for every pose", () => {
    const keys = new Set<string>();
    for (const character of CHARACTERS) {
      for (const pose of POSES_BY_CHARACTER[character]) {
        const key = characterTexture(character, pose);
        expect(key.startsWith(`${CHARACTER_TEXTURE_PREFIX}${character}-`)).toBe(true);
        expect(keys.has(key)).toBe(false);
        keys.add(key);
      }
    }
    expect(keys.size).toBe(2 * 5 + 2 * 10 + 2 * 4);
  });

  it("keeps the three pose sets to the expected names", () => {
    expect(KENNEY_POSES).toEqual(["stand", "walk1", "walk2", "jump", "fall"]);
    expect(CHARACTER_POSES).toBe(KENNEY_POSES);
    expect(OPTION_A_POSES).toEqual([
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
    ]);
    expect(STRIP_ANIMATIONS).toEqual(["idle", "run", "jump", "fall"]);
    expect(POSES_BY_CHARACTER["fire-kenney"]).toEqual(KENNEY_POSES);
    expect(POSES_BY_CHARACTER["ice-kenney"]).toEqual(KENNEY_POSES);
    expect(POSES_BY_CHARACTER["fire-female"]).toEqual(OPTION_A_POSES);
    expect(POSES_BY_CHARACTER["ice-adventurer"]).toEqual(OPTION_A_POSES);
    expect(POSES_BY_CHARACTER["fire-3d"]).toEqual(STRIP_ANIMATIONS);
    expect(POSES_BY_CHARACTER["ice-3d"]).toEqual(STRIP_ANIMATIONS);
  });

  it("derives each character's element from the shared mapping", () => {
    const expected: Record<Character, "fire" | "ice"> = {
      "fire-kenney": "fire",
      "fire-female": "fire",
      "fire-3d": "fire",
      "ice-kenney": "ice",
      "ice-adventurer": "ice",
      "ice-3d": "ice"
    };
    for (const character of CHARACTERS) {
      expect(elementForCharacter(character)).toBe(expected[character]);
    }
  });

  it("names the source assets and 3D strips consistently", () => {
    expect(kenneySourceKey("stand")).toBe("char-src-stand");
    expect(optionASourceKey("fire-female", "idle")).toBe("char-src-female-idle");
    expect(optionASourceKey("ice-adventurer", "skid")).toBe("char-src-adventurer-skid");
    expect(stripSourceKey("fire", "idle")).toBe("char-3d-src-fire-idle");
    expect(stripMetaKey("ice", "run")).toBe("char-3d-meta-ice-run");
    expect(stripAnimationKey("fire-3d", "idle")).toBe("char-fire-3d-idle-anim");
    expect(stripAnimationKey("ice-3d", "fall")).toBe("char-ice-3d-fall-anim");
    expect(STRIP_FRAME_WIDTH).toBe(256);
    expect(STRIP_FRAME_HEIGHT).toBe(320);
  });

  it("reads strip metadata and rejects malformed payloads", () => {
    const meta = {
      frames: 16,
      frameWidth: 256,
      frameHeight: 320,
      fps: 12,
      characterHeightPx: 302.04,
      groundPx: 9.76,
      bodyX: 115.69,
      footSwingPx: 158.92
    };
    expect(readStripMeta(sceneWithMeta(meta), "key")).toEqual(meta);
    expect(readStripMeta(sceneWithMeta(null), "key")).toBeNull();
    expect(readStripMeta(sceneWithMeta({ ...meta, fps: "12" }), "key")).toBeNull();
    expect(readStripMeta(sceneWithMeta({ frames: 16 }), "key")).toBeNull();
  });
});

describe("tile texture wrapping", () => {
  it("clamps every loaded level tile to its edges so stretched tiles do not bleed across the seam", () => {
    const loaded = new Set<string>([
      ...FOREST_TILE_NAMES.map(forestTexture),
      iceTexture("tundraMid")
    ]);
    const setWrap = vi.fn();
    const scene = {
      textures: {
        exists: (key: string) => loaded.has(key),
        get: (key: string) => {
          expect(loaded.has(key)).toBe(true);
          return { setWrap };
        }
      }
    } as unknown as Phaser.Scene;

    clampTileTextureWrap(scene);

    // WebGL CLAMP_TO_EDGE == 33071 (Phaser.Textures.WrapMode.CLAMP_TO_EDGE), on both axes.
    expect(setWrap).toHaveBeenCalledTimes(loaded.size);
    expect(setWrap).toHaveBeenCalledWith(33071, 33071);
  });

  it("ignores tiles that never finished loading", () => {
    const get = vi.fn();
    const scene = {
      textures: { exists: () => false, get }
    } as unknown as Phaser.Scene;

    expect(() => clampTileTextureWrap(scene)).not.toThrow();
    expect(get).not.toHaveBeenCalled();
  });
});
