import { describe, expect, it, vi } from "vitest";
import type Phaser from "phaser";
import type { Level } from "@forest-ice-fire/shared";
import type { RenderPlayer } from "./render-state";
import {
  createSharedCameraController,
  DEFAULT_MAX_ZOOM,
  type SharedCameraState
} from "./shared-camera";
import { SeparationIndicatorRenderer } from "./separation-indicator-renderer";

const LEVEL: Level = {
  id: "forest-01",
  theme: "forest",
  version: 1,
  worldWidth: 2000,
  worldHeight: 1000,
  spawns: { fire: { x: 100, y: 100 }, ice: { x: 140, y: 100 } },
  platforms: [
    { id: "ground", x: 0, y: 900, width: 2000, height: 100, oneWay: false, material: "ground" }
  ],
  hazards: [],
  gems: [
    { id: "fire-gem", element: "fire", x: 200, y: 200 },
    { id: "ice-gem", element: "ice", x: 300, y: 200 }
  ],
  checkpoints: [],
  exits: [
    { id: "fire-exit", element: "fire", x: 1800, y: 800, width: 48, height: 72 },
    { id: "ice-exit", element: "ice", x: 1850, y: 800, width: 48, height: 72 }
  ],
  decorations: [],
  teachingHints: [],
  suggestedPacing: "tutorial"
};

const VIEWPORT = { width: 800, height: 600 };

function player(playerId: string, centerX: number, centerY: number, alive = true): RenderPlayer {
  const element = playerId === "fire" ? "fire" : "ice";
  return {
    playerId,
    x: centerX - 11,
    y: centerY - 15,
    vx: 0,
    vy: 0,
    grounded: true,
    character: element === "fire" ? "fire-kenney" : "ice-kenney",
    element,
    facing: 1,
    alive,
    invulnerable: false,
    local: false
  };
}

function advance(
  update: (
    dtSeconds: number
  ) => ReturnType<ReturnType<typeof createSharedCameraController>["update"]>,
  dtSeconds: number,
  seconds: number
) {
  const frames = Math.round(seconds / dtSeconds);
  let state = update(dtSeconds);
  for (let index = 1; index < frames; index += 1) state = update(dtSeconds);
  return state;
}

describe("shared camera", () => {
  it("centers on body-center midpoint regardless of order and local identity", () => {
    const camera = createSharedCameraController();
    const fire = { ...player("fire", 700, 400), local: true };
    const ice = { ...player("ice", 1000, 600), local: false };
    const first = camera.update([fire, ice], LEVEL, VIEWPORT, 1 / 60);
    const second = camera.update([ice, fire], LEVEL, VIEWPORT, 1 / 60);
    expect(first).toEqual(second);
    expect(first.x).toBe(850);
    expect(first.y).toBe(500);
    expect(first.separation.directionX).toBeCloseTo(3 / Math.sqrt(13));
    expect(first.separation.directionY).toBeCloseTo(2 / Math.sqrt(13));
  });

  it("does not pan inside the box deadzone", () => {
    const camera = createSharedCameraController({ deadzone: { width: 100, height: 80 } });
    camera.reset([player("fire", 1000, 500), player("ice", 1020, 510)], LEVEL);
    const state = camera.update(
      [player("fire", 1035, 525), player("ice", 1055, 535)],
      LEVEL,
      VIEWPORT,
      1
    );
    expect(state.x).toBe(1010);
    expect(state.y).toBe(505);
  });

  it("pans only the overflow outside each deadzone edge", () => {
    const camera = createSharedCameraController({ deadzone: { width: 100, height: 80 } });
    camera.reset([player("fire", 1000, 500), player("ice", 1020, 510)], LEVEL);
    const state = camera.update(
      [player("fire", 1100, 600), player("ice", 1120, 610)],
      LEVEL,
      VIEWPORT,
      1
    );
    expect(state.x).toBeCloseTo(1060, 1);
    expect(state.y).toBeCloseTo(565, 1);
  });

  it("converges equally at 30 FPS and 144 FPS", () => {
    const run = (dt: number) => {
      const camera = createSharedCameraController({
        smoothingRate: 8,
        deadzone: { width: 0, height: 0 }
      });
      camera.reset([player("fire", 900, 500), player("ice", 920, 510)], LEVEL);
      return advance(
        () =>
          camera.update([player("fire", 1100, 500), player("ice", 1120, 510)], LEVEL, VIEWPORT, dt),
        dt,
        2
      );
    };
    const low = run(1 / 30);
    const high = run(1 / 144);
    expect(low.x).toBeCloseTo(1110, 4);
    expect(high.x).toBeCloseTo(low.x, 4);
    expect(low.y).toBeCloseTo(high.y, 4);
  });

  it("zooms in for nearby players and out as separation grows, within limits", () => {
    const camera = createSharedCameraController({ minZoom: 0.5, maxZoom: 2 });
    const near = camera.update(
      [player("fire", 1000, 500), player("ice", 1020, 510)],
      LEVEL,
      VIEWPORT,
      1
    );
    const far = camera.update(
      [player("fire", 400, 300), player("ice", 1600, 700)],
      LEVEL,
      VIEWPORT,
      1
    );
    expect(near.zoom).toBe(2);
    expect(far.zoom).toBeLessThan(near.zoom);
    expect(far.zoom).toBeGreaterThanOrEqual(0.5);
    const extreme = camera.update(
      [player("fire", 0, 0), player("ice", 2000, 1000)],
      LEVEL,
      VIEWPORT,
      1
    );
    expect(extreme.zoom).toBe(0.5);
  });

  it.each([
    { x: 0, y: 0 },
    { x: 2000, y: 0 },
    { x: 0, y: 1000 },
    { x: 2000, y: 1000 }
  ])("keeps the actual zoomed view inside level bounds at corner $x,$y", ({ x, y }) => {
    for (const minZoom of [0.25, 1, 4]) {
      const camera = createSharedCameraController({ minZoom, maxZoom: 4 });
      const state = camera.update(
        [player("fire", x, y), player("ice", x, y)],
        LEVEL,
        VIEWPORT,
        1 / 60
      );
      const halfWidth = VIEWPORT.width / (2 * state.zoom);
      const halfHeight = VIEWPORT.height / (2 * state.zoom);
      expect(state.x - halfWidth).toBeGreaterThanOrEqual(-1e-9);
      expect(state.y - halfHeight).toBeGreaterThanOrEqual(-1e-9);
      expect(state.x + halfWidth).toBeLessThanOrEqual(LEVEL.worldWidth + 1e-9);
      expect(state.y + halfHeight).toBeLessThanOrEqual(LEVEL.worldHeight + 1e-9);
    }
  });

  it("centers axes when the visible world is larger than the level", () => {
    const camera = createSharedCameraController({ minZoom: 0.1, maxZoom: 1 });
    const state = camera.update(
      [player("fire", 1000, 500), player("ice", 1020, 500)],
      { ...LEVEL, worldWidth: 400, worldHeight: 300 },
      VIEWPORT,
      1
    );
    expect(state.x).toBe(200);
    expect(state.y).toBe(150);
  });

  it("falls back to the living player and handles coincident players", () => {
    // Pin the zoom so the level-bounds clamp does not decide the expected x; this test is about
    // which player the focus follows, not about how much world is visible.
    const camera = createSharedCameraController({ maxZoom: 2 });
    const alive = camera.update(
      [player("fire", 300, 400), player("ice", 900, 500, false)],
      LEVEL,
      VIEWPORT,
      1
    );
    expect(alive.x).toBe(300);
    expect(alive.y).toBe(400);
    expect(alive.separation.visible).toBe(false);
    camera.reset([player("fire", 900, 500), player("ice", 900, 500)], LEVEL);
    const coincident = camera.update(
      [player("fire", 900, 500), player("ice", 900, 500)],
      LEVEL,
      VIEWPORT,
      1
    );
    expect(coincident.x).toBe(900);
    expect(coincident.separation.directionX).toBe(0);
    expect(coincident.separation.directionY).toBe(0);
    expect(coincident.separation.distance).toBe(0);
  });

  it("uses a centered fallback when both players are dead", () => {
    const camera = createSharedCameraController();
    const state = camera.update(
      [player("fire", 100, 100, false), player("ice", 200, 200, false)],
      LEVEL,
      VIEWPORT,
      1
    );
    expect(state.x).toBe(1000);
    expect(state.y).toBe(500);
    expect(state.separation.visible).toBe(false);
  });

  it.each([
    { x: 600, y: 500, dx: 1, dy: 0, edgeX: 772, edgeY: 300 },
    { x: 1400, y: 500, dx: -1, dy: 0, edgeX: 28, edgeY: 300 },
    { x: 1000, y: 100, dx: 0, dy: 1, edgeX: 400, edgeY: 572 },
    { x: 1000, y: 900, dx: 0, dy: -1, edgeX: 400, edgeY: 28 },
    { x: 1400, y: 800, dx: 0.6, dy: 0.8, edgeX: 604, edgeY: 572 }
  ])("anchors $dx,$dy separation at the inset screen edge", ({ x, y, dx, dy, edgeX, edgeY }) => {
    const camera = createSharedCameraController({ separationThreshold: 100 });
    const state = camera.update(
      [player("fire", x, y), player("ice", x + 200 * dx, y + 200 * dy)],
      LEVEL,
      VIEWPORT,
      1
    );
    expect(state.separation.visible).toBe(true);
    expect(state.separation.directionX).toBeCloseTo(dx);
    expect(state.separation.directionY).toBeCloseTo(dy);
    expect(state.separation.distance).toBeCloseTo(200);
    expect(state.separation.edgeX).toBeCloseTo(edgeX);
    expect(state.separation.edgeY).toBeCloseTo(edgeY);
  });

  it("hides the indicator at and below the separation threshold", () => {
    const camera = createSharedCameraController({ separationThreshold: 120 });
    const state = camera.update(
      [player("fire", 900, 500), player("ice", 1020, 500)],
      LEVEL,
      VIEWPORT,
      1
    );
    expect(state.separation.visible).toBe(false);
    expect(state.separation.distance).toBeCloseTo(120);
  });

  it("applies deadzone, zoom and bounds immediately with reduced motion", () => {
    const camera = createSharedCameraController({
      reducedMotion: true,
      deadzone: { width: 0, height: 0 },
      minZoom: 0.25,
      maxZoom: 3
    });
    camera.reset([player("fire", 1000, 500), player("ice", 1020, 500)], LEVEL);
    const state = camera.update(
      [player("fire", 1600, 800), player("ice", 1800, 850)],
      LEVEL,
      VIEWPORT,
      1 / 144
    );
    expect(state.x).toBe(1700);
    expect(state.y).toBe(825);
    expect(state.zoom).toBeCloseTo(800 / 350);
    expect(state.x + VIEWPORT.width / (2 * state.zoom)).toBeLessThanOrEqual(2000);
  });

  it("reset hard-cuts to a new level without returning to the old focus", () => {
    // Pinned zoom keeps the world-bounds clamp out of the expected values (see the test above).
    const camera = createSharedCameraController({ maxZoom: 2 });
    camera.update([player("fire", 1800, 900), player("ice", 1900, 900)], LEVEL, VIEWPORT, 1);
    camera.reset([player("fire", 100, 100), player("ice", 140, 100)], LEVEL);
    const state = camera.update(
      [player("fire", 100, 100), player("ice", 140, 100)],
      LEVEL,
      VIEWPORT,
      1 / 60
    );
    expect(state.x).toBe(200);
    expect(state.y).toBe(150);
    expect(state.zoom).toBe(2);
  });

  it("default zoom shows enough of the level to see the next platforms", () => {
    // The real canvas is 960x540 (Phaser.Scale.FIT keeps that internal size). At the old max zoom
    // of 2 the view was 480x270 world pixels, which at ground level showed only y 450..720 - the
    // next platform (forest-step-5, top y 448) was cropped off the screen.
    const viewport = { width: 960, height: 540 };
    const camera = createSharedCameraController();
    const state = camera.update(
      [player("fire", 100, 641), player("ice", 144, 641)],
      LEVEL,
      viewport,
      1 / 60
    );
    const visibleWidth = viewport.width / state.zoom;
    const visibleHeight = viewport.height / state.zoom;
    expect(visibleWidth).toBeGreaterThanOrEqual(800);
    expect(visibleHeight).toBeGreaterThanOrEqual(450);
    expect(state.zoom).toBeLessThanOrEqual(DEFAULT_MAX_ZOOM);
  });
});

describe("separation indicator renderer", () => {
  function setup() {
    const graphics = {
      setScrollFactor: vi.fn().mockReturnThis(),
      setDepth: vi.fn().mockReturnThis(),
      clear: vi.fn(),
      fillStyle: vi.fn(),
      fillTriangle: vi.fn(),
      lineStyle: vi.fn(),
      strokeCircle: vi.fn()
    };
    const label = {
      setOrigin: vi.fn().mockReturnThis(),
      setScrollFactor: vi.fn().mockReturnThis(),
      setDepth: vi.fn().mockReturnThis(),
      setVisible: vi.fn(),
      setPosition: vi.fn().mockReturnThis(),
      setText: vi.fn().mockReturnThis()
    };
    const scene = {
      add: {
        graphics: () => graphics,
        text: () => label
      }
    } as unknown as Phaser.Scene;
    const renderer = new SeparationIndicatorRenderer(scene);
    return { renderer, graphics, label };
  }

  const separated: SharedCameraState = {
    x: 1000,
    y: 500,
    zoom: 1,
    separation: {
      visible: true,
      directionX: 1,
      directionY: 0,
      distance: 321.4,
      edgeX: 772,
      edgeY: 300
    }
  };

  it("pins arrow and text to the screen and draws shape plus distance cues", () => {
    const { renderer, graphics, label } = setup();
    renderer.draw(separated, VIEWPORT);
    expect(graphics.setScrollFactor).toHaveBeenCalledWith(0);
    expect(label.setScrollFactor).toHaveBeenCalledWith(0);
    expect(graphics.fillTriangle).toHaveBeenCalledOnce();
    expect(graphics.strokeCircle).toHaveBeenCalledWith(772, 300, 14);
    expect(label.setVisible).toHaveBeenCalledWith(true);
    expect(label.setText).toHaveBeenCalledWith("SEPARATE 321 px");
    expect(label.setPosition).toHaveBeenCalledWith(740, 300);
  });

  it("clears the arrow and hides text when players are no longer separated", () => {
    const { renderer, graphics, label } = setup();
    renderer.draw(separated, VIEWPORT);
    graphics.fillTriangle.mockClear();
    renderer.draw(
      { ...separated, separation: { ...separated.separation, visible: false } },
      VIEWPORT
    );
    expect(graphics.clear).toHaveBeenCalledTimes(2);
    expect(graphics.fillTriangle).not.toHaveBeenCalled();
    expect(label.setVisible).toHaveBeenLastCalledWith(false);
  });
});
