import { describe, expect, it, vi } from "vitest";

vi.mock("phaser", () => {
  class Scene {
    readonly events = new EventTarget();
    constructor(readonly key: string) {}
  }
  class EventEmitter {
    private readonly target = new EventTarget();
    once(event: string, listener: () => void): this {
      this.target.addEventListener(event, listener, { once: true });
      return this;
    }
    emit(event: string): void {
      this.target.dispatchEvent(new Event(event));
    }
  }
  return {
    default: {
      Scene,
      Events: { EventEmitter },
      Scenes: { Events: { SHUTDOWN: "shutdown" } },
      Input: { Keyboard: { JustDown: vi.fn(() => false) } }
    }
  };
});

import Phaser from "phaser";
import { LEVELS } from "@forest-ice-fire/shared";
import * as stateRendererModule from "./state-renderer";
import {
  ArtPreviewScene,
  PREVIEW_LEVEL_IDS,
  previewFrameFor,
  resolvePreviewLevel
} from "./art-preview-scene";

describe("resolvePreviewLevel", () => {
  it("accepts every real level id", () => {
    for (const id of PREVIEW_LEVEL_IDS) {
      expect(resolvePreviewLevel(id).id).toBe(id);
    }
  });

  it("falls back to the first level for unknown or missing ids", () => {
    expect(resolvePreviewLevel("nope").id).toBe(LEVELS[0].id);
    expect(resolvePreviewLevel(null).id).toBe(LEVELS[0].id);
  });
});

describe("previewFrameFor", () => {
  const level = LEVELS[1];

  it("places one player per element on the level spawns", () => {
    const frame = previewFrameFor(level, { gemsCollected: false, checkpointsActivated: false });
    expect(frame.players.map((player) => player.element)).toEqual(["fire", "ice"]);
    for (const player of frame.players) {
      expect(player.x).toBe(level.spawns[player.element].x);
      expect(player.y).toBe(level.spawns[player.element].y);
      expect(player.alive).toBe(true);
    }
  });

  it("toggles flip the collected and activated id sets", () => {
    const off = previewFrameFor(level, { gemsCollected: false, checkpointsActivated: false });
    expect(off.collectedGemIds).toEqual([]);
    expect(off.activatedCheckpointIds).toEqual([]);
    const on = previewFrameFor(level, { gemsCollected: true, checkpointsActivated: true });
    expect(on.collectedGemIds).toEqual(level.gems.map((gem) => gem.id));
    expect(on.activatedCheckpointIds).toEqual(level.checkpoints.map((c) => c.id));
  });
});

describe("ArtPreviewScene lifecycle", () => {
  function bootScene(): {
    scene: ArtPreviewScene;
    texts: { destroy: ReturnType<typeof vi.fn> }[];
  } {
    const destroy = vi.fn();
    vi.spyOn(stateRendererModule, "StateRenderer").mockImplementation(function () {
      return {
        destroy,
        draw: vi.fn(),
        updatePlayers: vi.fn()
      } as unknown as stateRendererModule.StateRenderer;
    });
    vi.spyOn(stateRendererModule.StateRenderer, "prepare").mockImplementation(vi.fn());
    vi.spyOn(stateRendererModule.StateRenderer, "preload").mockImplementation(vi.fn());
    const texts: { destroy: ReturnType<typeof vi.fn> }[] = [];
    const scene = new ArtPreviewScene();
    scene.cameras = {
      main: { centerOn: vi.fn(), setZoom: vi.fn(), zoom: 1, scrollX: 0, scrollY: 0 }
    } as never;
    scene.input = {} as never;
    scene.registry = { get: vi.fn(() => undefined) } as never;
    scene.add = {
      text: vi.fn(() => {
        const text = {
          setAlpha: vi.fn(function (this: object) {
            return this;
          }),
          setScrollFactor: vi.fn(function (this: object) {
            return this;
          }),
          setDepth: vi.fn(function (this: object) {
            return this;
          }),
          setText: vi.fn(),
          destroy: vi.fn()
        };
        texts.push(text);
        return text;
      })
    } as never;
    scene.events = new Phaser.Events.EventEmitter();
    scene.create();
    return { scene, texts };
  }

  it("draws the level once on create and destroys everything on shutdown", () => {
    const { scene, texts } = bootScene();
    const before = texts.length;
    expect(before).toBeGreaterThan(0); // hud + teaching hints
    scene.events.emit(Phaser.Scenes.Events.SHUTDOWN);
    expect(texts.slice(0, before).every((text) => text.destroy.mock.calls.length === 1)).toBe(true);
    expect(scene["stateRenderer"]).toBeNull();
    expect(scene["hintObjects"]).toEqual([]);
  });

  it("rebuilds the frame when the level key switches", () => {
    const { scene } = bootScene();
    const renderer = scene["stateRenderer"] as unknown as { draw: ReturnType<typeof vi.fn> };
    expect(renderer.draw).toHaveBeenCalledTimes(1);
    scene["level"] = resolvePreviewLevel(PREVIEW_LEVEL_IDS[2]);
    scene["loadLevel"]();
    expect(renderer.draw).toHaveBeenCalledTimes(2);
    expect(renderer.draw.mock.calls[1]?.[0]?.level.id).toBe(PREVIEW_LEVEL_IDS[2]);
  });
});
