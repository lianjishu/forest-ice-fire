import { describe, expect, it, vi } from "vitest";
import type Phaser from "phaser";
import { LEVELS, type Level } from "@forest-ice-fire/shared";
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
  fillCircle: ReturnType<typeof vi.fn>;
  fillTriangle: ReturnType<typeof vi.fn>;
  lineStyle: ReturnType<typeof vi.fn>;
  strokeRect: ReturnType<typeof vi.fn>;
  setDepth: ReturnType<typeof vi.fn>;
  setScrollFactor: ReturnType<typeof vi.fn>;
}

interface FakeImage {
  texture: { key: string };
  setTexture: ReturnType<typeof vi.fn>;
  setPosition: ReturnType<typeof vi.fn>;
  setFlipX: ReturnType<typeof vi.fn>;
  setAlpha: ReturnType<typeof vi.fn>;
  setScale: ReturnType<typeof vi.fn>;
  setOrigin: ReturnType<typeof vi.fn>;
  setDepth: ReturnType<typeof vi.fn>;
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
    fillCircle: vi.fn(record("fillCircle")),
    fillTriangle: vi.fn(record("fillTriangle")),
    lineStyle: vi.fn(record("lineStyle")),
    strokeRect: vi.fn(record("strokeRect")),
    // Phaser's Graphics setters are chainable; the renderer relies on that for `setDepth`.
    setDepth: vi.fn(() => graphics),
    setScrollFactor: vi.fn(() => graphics)
  };
  return graphics;
}

function makeImage(): FakeImage {
  const image: FakeImage = {
    texture: { key: "char-fire-stand" },
    setTexture: vi.fn((key: string) => {
      image.texture = { key };
      return image;
    }),
    setPosition: vi.fn(() => image),
    setFlipX: vi.fn(() => image),
    setAlpha: vi.fn(() => image),
    setScale: vi.fn(() => image),
    setOrigin: vi.fn(() => image),
    setDepth: vi.fn(() => image),
    destroy: vi.fn()
  };
  return image;
}

/** A scene stub covering exactly the surface `StateRenderer` touches. */
function makeScene() {
  const graphics = makeGraphics();
  const images: FakeImage[] = [];
  const scene = {
    cameras: {
      main: {
        setBounds: vi.fn(),
        setBackgroundColor: vi.fn()
      }
    },
    add: {
      graphics: vi.fn(() => graphics),
      image: vi.fn(() => {
        const image = makeImage();
        images.push(image);
        return image;
      })
    },
    textures: {
      exists: vi.fn(() => false)
    },
    time: { now: 0 }
  };
  return { scene: scene as unknown as Phaser.Scene, graphics, images };
}

const LEVEL: Level = LEVELS.find((level) => level.id === "forest-01")!;

const PLAYER: RenderPlayer = {
  playerId: "p1",
  x: 100,
  y: 600,
  vx: 0,
  vy: 0,
  grounded: true,
  element: "fire",
  facing: 1,
  alive: true,
  invulnerable: false,
  local: true
};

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
    const { scene, images } = makeScene();
    const renderer = new StateRenderer(scene);
    renderer.draw({ level: LEVEL, players: [], collectedGemIds: [], activatedCheckpointIds: [] });

    renderer.updatePlayers([PLAYER], [], []);

    expect(images.length).toBeGreaterThan(0);
    expect(images[0]!.setPosition).toHaveBeenCalled();
  });

  it("removes the sprite of a player that disappeared", () => {
    const { scene, images } = makeScene();
    const renderer = new StateRenderer(scene);
    renderer.draw({
      level: LEVEL,
      players: [PLAYER],
      collectedGemIds: [],
      activatedCheckpointIds: []
    });
    expect(images).toHaveLength(1);

    renderer.updatePlayers([], [], []);

    expect(images[0]!.destroy).toHaveBeenCalled();
  });
});
