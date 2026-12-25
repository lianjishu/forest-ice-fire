import { describe, expect, it, vi } from "vitest";
import type Phaser from "phaser";
import { LEVELS, type Character, type Level } from "@forest-ice-fire/shared";
import { StateRenderer } from "./state-renderer";
import type { RenderPlayer } from "./render-state";

/**
 * Integration tests for the render loop, not for pure helpers.
 *
 * Two real bugs slipped through the existing suite because it only exercised pure functions:
 *
 * - collected gems never disappeared, because `updatePlayers` (the per-frame call) never repainted
 *   the dynamic layer;
 * - the countdown froze, because no snapshot reached the client during the countdown phase.
 *
 * Both were "server state is right, the per-frame call does nothing" bugs. These tests drive
 * `StateRenderer` through the same calls `GameplayScene.update()` makes and assert on what the
 * graphics buffer actually receives.
 */

interface FakeGraphics {
  calls: string[];
  clear: ReturnType<typeof vi.fn>;
  fillStyle: ReturnType<typeof vi.fn>;
  fillRect: ReturnType<typeof vi.fn>;
  fillRoundedRect: ReturnType<typeof vi.fn>;
  fillCircle: ReturnType<typeof vi.fn>;
  fillEllipse: ReturnType<typeof vi.fn>;
  fillTriangle: ReturnType<typeof vi.fn>;
  lineStyle: ReturnType<typeof vi.fn>;
  lineBetween: ReturnType<typeof vi.fn>;
  strokeRect: ReturnType<typeof vi.fn>;
  setDepth: ReturnType<typeof vi.fn>;
  setScrollFactor: ReturnType<typeof vi.fn>;
  setVisible: ReturnType<typeof vi.fn>;
  setAlpha: ReturnType<typeof vi.fn>;
  destroy: ReturnType<typeof vi.fn>;
}

interface FakeText {
  value: string;
  color: string;
  depth: number | null;
  setOrigin: ReturnType<typeof vi.fn>;
  setDepth: ReturnType<typeof vi.fn>;
  setText: ReturnType<typeof vi.fn>;
  setColor: ReturnType<typeof vi.fn>;
  destroy: ReturnType<typeof vi.fn>;
}

interface FakeSprite {
  kind: "image" | "sprite";
  texture: { key: string };
  frame: { name: string | number };
  anims: {
    play: ReturnType<typeof vi.fn>;
    timeScale: number;
  };
  setTexture: ReturnType<typeof vi.fn>;
  setPosition: ReturnType<typeof vi.fn>;
  setFlipX: ReturnType<typeof vi.fn>;
  setAlpha: ReturnType<typeof vi.fn>;
  setScale: ReturnType<typeof vi.fn>;
  setOrigin: ReturnType<typeof vi.fn>;
  setDepth: ReturnType<typeof vi.fn>;
  setVisible: ReturnType<typeof vi.fn>;
  setFrame: ReturnType<typeof vi.fn>;
  destroy: ReturnType<typeof vi.fn>;
}

function makeGraphics(): FakeGraphics {
  const calls: string[] = [];
  const record =
    (name: string) =>
    (..._args: unknown[]): void => {
      calls.push(name);
    };
  const graphics = {
    calls,
    clear: vi.fn(record("clear")),
    fillStyle: vi.fn(record("fillStyle")),
    fillRect: vi.fn(record("fillRect")),
    fillRoundedRect: vi.fn(record("fillRoundedRect")),
    fillCircle: vi.fn(record("fillCircle")),
    fillEllipse: vi.fn(record("fillEllipse")),
    fillTriangle: vi.fn(record("fillTriangle")),
    lineStyle: vi.fn(record("lineStyle")),
    lineBetween: vi.fn(record("lineBetween")),
    strokeRect: vi.fn(record("strokeRect")),
    // Phaser's Graphics setters are chainable; the renderer relies on that for `setDepth`.
    setDepth: vi.fn(() => graphics),
    setScrollFactor: vi.fn(() => graphics),
    setVisible: vi.fn(() => graphics),
    setAlpha: vi.fn(() => graphics),
    destroy: vi.fn()
  };
  return graphics;
}

function makeSprite(kind: "image" | "sprite", textureKey: string): FakeSprite {
  const sprite: FakeSprite = {
    kind,
    texture: { key: textureKey },
    frame: { name: 0 },
    anims: { play: vi.fn(), timeScale: 1 },
    setTexture: vi.fn((key: string) => {
      sprite.texture = { key };
      return sprite;
    }),
    setPosition: vi.fn(() => sprite),
    setFlipX: vi.fn(() => sprite),
    setAlpha: vi.fn(() => sprite),
    setScale: vi.fn(() => sprite),
    setOrigin: vi.fn(() => sprite),
    setDepth: vi.fn(() => sprite),
    setVisible: vi.fn(() => sprite),
    setFrame: vi.fn((frame: string | number) => {
      sprite.frame = { name: frame };
      return sprite;
    }),
    destroy: vi.fn()
  };
  return sprite;
}

function makeText(value: string): FakeText {
  const text: FakeText = {
    value,
    color: "",
    depth: null,
    setOrigin: vi.fn(() => text),
    setDepth: vi.fn((depth: number) => {
      text.depth = depth;
      return text;
    }),
    setText: vi.fn((next: string) => {
      text.value = next;
      return text;
    }),
    setColor: vi.fn((next: string) => {
      text.color = next;
      return text;
    }),
    destroy: vi.fn()
  };
  return text;
}

/** A scene stub covering exactly the surface `StateRenderer` touches. */
function makeScene(options: { json?: Record<string, unknown> } = {}) {
  const graphics = makeGraphics();
  const graphicsList: FakeGraphics[] = [];
  const sprites: FakeSprite[] = [];
  const texts: FakeText[] = [];
  const scene = {
    cameras: {
      main: {
        setBounds: vi.fn(),
        setBackgroundColor: vi.fn()
      }
    },
    add: {
      graphics: vi.fn(() => {
        // The first graphics object is the renderer's dynamic layer; later ones are the fallback
        // level art and option-A ground shadows.
        const next = graphicsList.length === 0 ? graphics : makeGraphics();
        graphicsList.push(next);
        return next;
      }),
      text: vi.fn((_x: number, _y: number, value: string, _style?: unknown) => {
        const text = makeText(value);
        texts.push(text);
        return text;
      }),
      image: vi.fn((_x: number, _y: number, key: string) => {
        const sprite = makeSprite("image", key);
        sprites.push(sprite);
        return sprite;
      }),
      sprite: vi.fn((_x: number, _y: number, key: string) => {
        const sprite = makeSprite("sprite", key);
        sprites.push(sprite);
        return sprite;
      })
    },
    textures: {
      exists: vi.fn(() => false)
    },
    cache: {
      json: {
        get: vi.fn((key: string) => options.json?.[key] ?? null)
      }
    },
    anims: {
      exists: vi.fn(() => false),
      create: vi.fn(),
      generateFrameNumbers: vi.fn(() => [])
    },
    time: { now: 0 }
  };
  return { scene: scene as unknown as Phaser.Scene, graphics, graphicsList, sprites, texts };
}

const LEVEL: Level = LEVELS.find((level) => level.id === "forest-01")!;

const PLAYER: RenderPlayer = {
  playerId: "p1",
  x: 100,
  y: 600,
  vx: 0,
  vy: 0,
  grounded: true,
  character: "fire-kenney",
  element: "fire",
  facing: 1,
  alive: true,
  invulnerable: false,
  local: true
};

function playerOf(character: Character, playerId = "p1"): RenderPlayer {
  return {
    ...PLAYER,
    playerId,
    character,
    element: character.startsWith("ice") ? "ice" : "fire"
  };
}

function drawCount(graphics: FakeGraphics): number {
  return graphics.calls.length;
}

describe("state renderer integration", () => {
  it("paints the dynamic layer once on draw", () => {
    const { scene, graphics } = makeScene();
    const renderer = new StateRenderer(scene);

    renderer.draw({ level: LEVEL, players: [], collectedGemIds: [], activatedCheckpointIds: [] });

    // Gems, checkpoints and exits all write to the buffer.
    expect(graphics.fillTriangle).toHaveBeenCalled();
    expect(graphics.strokeRect).toHaveBeenCalled();
    expect(drawCount(graphics)).toBeGreaterThan(0);
  });

  it("does not repaint when the per-frame call sees the same gem and checkpoint sets", () => {
    const { scene, graphics } = makeScene();
    const renderer = new StateRenderer(scene);
    renderer.draw({ level: LEVEL, players: [], collectedGemIds: [], activatedCheckpointIds: [] });
    graphics.clear.mockClear();

    // This is the call GameplayScene.update() makes on every frame.
    renderer.updatePlayers([PLAYER], [], []);

    // Repainting 60x/second would be wasteful, so an unchanged set must not clear the buffer.
    expect(graphics.clear).not.toHaveBeenCalled();
  });

  it("repaints the dynamic layer when a gem is collected", () => {
    const { scene, graphics } = makeScene();
    const renderer = new StateRenderer(scene);
    renderer.draw({ level: LEVEL, players: [], collectedGemIds: [], activatedCheckpointIds: [] });
    const beforeRepaint = drawCount(graphics);
    graphics.clear.mockClear();

    const gemId = LEVEL.gems[0]!.id;
    renderer.updatePlayers([PLAYER], [gemId], []);

    // The regression: without the repaint the collected gem stayed on screen forever.
    expect(graphics.clear).toHaveBeenCalled();
    // Count only the commands issued by the repaint, not the whole run.
    const repaintCommands = drawCount(graphics) - beforeRepaint;
    // A gem costs three commands (glow circle, two triangles, highlight circle), so the repaint
    // must draw strictly less than the original paint of the full dynamic layer.
    expect(repaintCommands).toBeGreaterThan(0);
    expect(repaintCommands).toBeLessThan(beforeRepaint);
  });

  it("repaints the dynamic layer when a checkpoint is activated", () => {
    const { scene, graphics } = makeScene();
    const renderer = new StateRenderer(scene);
    renderer.draw({ level: LEVEL, players: [], collectedGemIds: [], activatedCheckpointIds: [] });
    graphics.clear.mockClear();

    const checkpointId = LEVEL.checkpoints[0]!.id;
    renderer.updatePlayers([PLAYER], [], [checkpointId]);

    expect(graphics.clear).toHaveBeenCalled();
  });

  it("labels checkpoints as inactive until activated and exits by element", () => {
    const { scene, texts } = makeScene();
    const renderer = new StateRenderer(scene);
    renderer.draw({ level: LEVEL, players: [], collectedGemIds: [], activatedCheckpointIds: [] });

    const inactiveCount = LEVEL.checkpoints.length;
    expect(texts.filter((text) => text.value === "检查点 · 未激活")).toHaveLength(inactiveCount);
    expect(texts.some((text) => text.value === "火 · 出口")).toBe(true);
    expect(texts.some((text) => text.value === "冰 · 出口")).toBe(true);

    const checkpointId = LEVEL.checkpoints[0]!.id;
    renderer.updatePlayers([PLAYER], [], [checkpointId]);

    // Repainting must update the existing label in place rather than stacking a duplicate.
    expect(texts).toHaveLength(inactiveCount + LEVEL.exits.length);
    expect(texts.filter((text) => text.value === "检查点 · 已激活")).toHaveLength(1);
    expect(texts.filter((text) => text.value === "检查点 · 未激活")).toHaveLength(
      inactiveCount - 1
    );
  });

  it("draws a check badge once a checkpoint is activated", () => {
    const { scene, graphics } = makeScene();
    const renderer = new StateRenderer(scene);
    renderer.draw({ level: LEVEL, players: [], collectedGemIds: [], activatedCheckpointIds: [] });
    // Inactive checkpoints still draw their pedestal and banner outline.
    expect(graphics.fillRoundedRect).toHaveBeenCalled();
    expect(graphics.strokeRect).toHaveBeenCalled();
    graphics.lineBetween.mockClear();

    const checkpointId = LEVEL.checkpoints[0]!.id;
    renderer.updatePlayers([PLAYER], [], [checkpointId]);

    // Two strokes form the check mark; draws an active checkpoint and nothing else.
    expect(graphics.lineBetween).toHaveBeenCalledTimes(2);
  });

  it("removes floating labels when the renderer is destroyed", () => {
    const { scene, texts } = makeScene();
    const renderer = new StateRenderer(scene);
    renderer.draw({ level: LEVEL, players: [], collectedGemIds: [], activatedCheckpointIds: [] });

    renderer.destroy();

    expect(texts).toHaveLength(LEVEL.checkpoints.length + LEVEL.exits.length);
    expect(texts.every((text) => text.destroy.mock.calls.length > 0)).toBe(true);
  });

  it("keeps the dynamic layer stable when the same ids arrive in a different order", () => {
    const { scene, graphics } = makeScene();
    const renderer = new StateRenderer(scene);
    const gemIds = LEVEL.gems.map((gem) => gem.id);
    renderer.draw({
      level: LEVEL,
      players: [],
      collectedGemIds: gemIds,
      activatedCheckpointIds: []
    });
    graphics.clear.mockClear();

    renderer.updatePlayers([PLAYER], [...gemIds].reverse(), []);

    // Snapshot arrays are not order-stable, so a reorder must not trigger a repaint.
    expect(graphics.clear).not.toHaveBeenCalled();
  });

  it("always syncs player sprites on the per-frame call", () => {
    const { scene, sprites } = makeScene();
    const renderer = new StateRenderer(scene);
    renderer.draw({ level: LEVEL, players: [], collectedGemIds: [], activatedCheckpointIds: [] });

    renderer.updatePlayers([PLAYER], [], []);

    expect(sprites.length).toBeGreaterThan(0);
    expect(sprites[0]!.setPosition).toHaveBeenCalled();
  });

  it("removes the sprite of a player that disappeared", () => {
    const { scene, sprites } = makeScene();
    const renderer = new StateRenderer(scene);
    renderer.draw({
      level: LEVEL,
      players: [PLAYER],
      collectedGemIds: [],
      activatedCheckpointIds: []
    });
    expect(sprites).toHaveLength(1);

    renderer.updatePlayers([], [], []);

    expect(sprites[0]!.destroy).toHaveBeenCalled();
  });

  it("picks textures from the character, not just the element", () => {
    const { scene, sprites } = makeScene();
    const renderer = new StateRenderer(scene);
    renderer.draw({ level: LEVEL, players: [], collectedGemIds: [], activatedCheckpointIds: [] });

    renderer.updatePlayers([playerOf("fire-kenney"), playerOf("ice-adventurer", "p2")], [], []);

    expect(sprites.map((sprite) => sprite.texture.key)).toEqual([
      "char-fire-kenney-stand",
      "char-ice-adventurer-idle"
    ]);
    expect(sprites.every((sprite) => sprite.kind === "image")).toBe(true);
  });

  it("switches an option-A player to walk and skid poses, and draws its shadow", () => {
    const { scene, sprites, graphicsList } = makeScene();
    const renderer = new StateRenderer(scene);
    renderer.draw({
      level: LEVEL,
      players: [playerOf("fire-female")],
      collectedGemIds: [],
      activatedCheckpointIds: []
    });
    const image = sprites[0]!;
    expect(image.texture.key).toBe("char-fire-female-idle");
    // The ground shadow is its own graphics object at depth -9, above the platform art (-10).
    expect(
      graphicsList.some((graphics) => graphics.setDepth.mock.calls.some(([depth]) => depth === -9))
    ).toBe(true);

    scene.time.now = 100;
    renderer.updatePlayers([{ ...playerOf("fire-female"), x: 120, vx: 220 }], [], []);
    expect(image.texture.key).toBe("char-fire-female-walk1");

    scene.time.now = 200;
    renderer.updatePlayers([{ ...playerOf("fire-female"), x: 120, vx: 0 }], [], []);
    expect(image.texture.key).toBe("char-fire-female-skid");
  });

  it("breathes between idle and stand while standing still", () => {
    const { scene, sprites } = makeScene();
    const renderer = new StateRenderer(scene);
    renderer.draw({
      level: LEVEL,
      players: [playerOf("fire-female")],
      collectedGemIds: [],
      activatedCheckpointIds: []
    });
    const image = sprites[0]!;
    expect(image.texture.key).toBe("char-fire-female-idle");

    for (const now of [100, 200, 300, 400, 500, 600]) {
      scene.time.now = now;
      renderer.updatePlayers([playerOf("fire-female")], [], []);
    }
    expect(image.texture.key).toBe("char-fire-female-stand");
  });

  it("plays cheer1/cheer2 while the level is cleared, then returns to idle", () => {
    const { scene, sprites } = makeScene();
    const renderer = new StateRenderer(scene);
    renderer.draw({
      level: LEVEL,
      players: [playerOf("fire-female")],
      collectedGemIds: [],
      activatedCheckpointIds: []
    });
    const image = sprites[0]!;

    for (const now of [100, 200, 300]) {
      scene.time.now = now;
      renderer.updatePlayers([{ ...playerOf("fire-female"), cheering: true }], [], []);
    }
    expect(image.texture.key).toBe("char-fire-female-cheer2");

    scene.time.now = 400;
    renderer.updatePlayers([{ ...playerOf("fire-female"), cheering: false }], [], []);
    expect(image.texture.key).toBe("char-fire-female-idle");
  });

  it("keeps an option-A body visible where it died, then restores it on respawn", () => {
    const { scene, sprites } = makeScene();
    const renderer = new StateRenderer(scene);
    renderer.draw({
      level: LEVEL,
      players: [playerOf("fire-female")],
      collectedGemIds: [],
      activatedCheckpointIds: []
    });
    const image = sprites[0]!;

    scene.time.now = 50;
    renderer.updatePlayers([{ ...playerOf("fire-female"), alive: false }], [], []);
    expect(image.texture.key).toBe("char-fire-female-hurt");
    expect(image.setVisible).not.toHaveBeenCalledWith(false);

    // After 700 ms the hurt body has faded out completely.
    scene.time.now = 750;
    renderer.updatePlayers([{ ...playerOf("fire-female"), alive: false }], [], []);
    expect(image.setAlpha).toHaveBeenLastCalledWith(0);

    scene.time.now = 150;
    renderer.updatePlayers([{ ...playerOf("fire-female"), alive: true, x: 96 }], [], []);
    expect(image.texture.key).not.toBe("char-fire-female-hurt");
  });

  it("uses a sprite, advances strip frames, and cross-fades on a state change", () => {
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
    const { scene, sprites } = makeScene({
      json: {
        "char-3d-meta-fire-idle": meta,
        "char-3d-meta-fire-run": { ...meta, fps: 24 }
      }
    });
    const renderer = new StateRenderer(scene);
    renderer.draw({ level: LEVEL, players: [], collectedGemIds: [], activatedCheckpointIds: [] });

    renderer.updatePlayers([playerOf("fire-3d")], [], []);
    expect(sprites).toHaveLength(1);
    expect(sprites[0]!.kind).toBe("sprite");
    expect(sprites[0]!.texture.key).toBe("char-fire-3d-idle");
    expect(sprites[0]!.frame.name).toBe(0);
    expect(sprites[0]!.setVisible).toHaveBeenCalledWith(true);

    // Idle at 12 fps: 90 ms later the second frame is showing.
    scene.time.now = 90;
    renderer.updatePlayers([playerOf("fire-3d")], [], []);
    expect(sprites[0]!.frame.name).toBe(1);

    // Starting to run swaps to the run strip and leaves a fading ghost of the idle pose.
    scene.time.now = 100;
    renderer.updatePlayers([{ ...playerOf("fire-3d"), vx: 220 }], [], []);
    expect(sprites).toHaveLength(2);
    expect(sprites[0]!.texture.key).toBe("char-fire-3d-run");
    expect(sprites[0]!.frame.name).toBe(0);
    expect(sprites[1]!.texture.key).toBe("char-fire-3d-idle");
    expect(sprites[1]!.frame.name).toBe(1);

    // 80 ms later the ghost is gone.
    scene.time.now = 200;
    renderer.updatePlayers([{ ...playerOf("fire-3d"), vx: 220 }], [], []);
    expect(sprites[1]!.destroy).toHaveBeenCalled();
  });

  it("hides a dead Kenney or 3D character", () => {
    const { scene, sprites } = makeScene();
    const renderer = new StateRenderer(scene);
    renderer.draw({ level: LEVEL, players: [], collectedGemIds: [], activatedCheckpointIds: [] });
    renderer.updatePlayers([playerOf("fire-kenney"), playerOf("ice-3d", "p2")], [], []);

    renderer.updatePlayers(
      [
        { ...playerOf("fire-kenney"), alive: false },
        { ...playerOf("ice-3d", "p2"), alive: false }
      ],
      [],
      []
    );

    expect(sprites[0]!.setVisible).toHaveBeenLastCalledWith(false);
    expect(sprites[1]!.setVisible).toHaveBeenLastCalledWith(false);
  });

  it("rebuilds the controller when a player changes character", () => {
    const { scene, sprites } = makeScene();
    const renderer = new StateRenderer(scene);
    renderer.draw({ level: LEVEL, players: [], collectedGemIds: [], activatedCheckpointIds: [] });
    renderer.updatePlayers([playerOf("fire-kenney")], [], []);
    expect(sprites[0]!.texture.key).toBe("char-fire-kenney-stand");

    renderer.updatePlayers([playerOf("fire-female")], [], []);

    expect(sprites[0]!.destroy).toHaveBeenCalled();
    expect(sprites).toHaveLength(2);
    expect(sprites[1]!.texture.key).toBe("char-fire-female-idle");
  });
});
