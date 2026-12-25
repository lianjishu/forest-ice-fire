import { afterEach, describe, expect, it, vi } from "vitest";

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
      Scenes: { Events: { SHUTDOWN: "shutdown" } }
    }
  };
});

import Phaser from "phaser";
import * as stateRendererModule from "./state-renderer";
import { RoomPreviewScene } from "./room-preview-scene";

describe("RoomPreviewScene shutdown", () => {
  afterEach(() => vi.restoreAllMocks());

  it("destroys renderer resources and teaching texts and drops their references", () => {
    const destroy = vi.fn();
    vi.spyOn(stateRendererModule, "StateRenderer").mockImplementation(function () {
      return { destroy, draw: vi.fn() } as unknown as stateRendererModule.StateRenderer;
    });
    vi.spyOn(stateRendererModule.StateRenderer, "prepare").mockImplementation(vi.fn());
    const texts: { setAlpha: ReturnType<typeof vi.fn>; destroy: ReturnType<typeof vi.fn> }[] = [];
    const scene = new RoomPreviewScene();
    scene.cameras = { main: { centerOn: vi.fn(), setZoom: vi.fn() } } as never;
    scene.add = {
      text: vi.fn(() => {
        const text = {
          setAlpha: vi.fn(function (this: object) {
            return this;
          }),
          destroy: vi.fn()
        };
        texts.push(text);
        return text;
      })
    } as never;
    scene.events = new Phaser.Events.EventEmitter();

    scene.create();
    const firstTexts = [...texts];
    scene.events.emit(Phaser.Scenes.Events.SHUTDOWN);

    expect(destroy).toHaveBeenCalledTimes(1);
    expect(firstTexts.length).toBeGreaterThan(0);
    expect(firstTexts.every((text) => text.destroy.mock.calls.length === 1)).toBe(true);
    expect(scene["stateRenderer"]).toBeNull();
    expect(scene["teachingTexts"]).toEqual([]);

    scene.create();
    scene.events.emit(Phaser.Scenes.Events.SHUTDOWN);
    expect(destroy).toHaveBeenCalledTimes(2);
    expect(texts.every((text) => text.destroy.mock.calls.length === 1)).toBe(true);
  });
});
