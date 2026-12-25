// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

const spies = vi.hoisted(() => ({
  draw: vi.fn(),
  updatePlayers: vi.fn(),
  destroy: vi.fn(),
  prepare: vi.fn(),
  preload: vi.fn(),
  cameraReset: vi.fn()
}));

vi.mock("phaser", () => {
  class Scene {
    constructor(readonly key: string) {}
  }
  class EventEmitter {
    private readonly target = new EventTarget();
    once(event: string, listener: () => void, context?: unknown): this {
      this.target.addEventListener(event, listener.bind(context), { once: true });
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
      Scale: { Events: { RESIZE: "resize" } }
    }
  };
});

vi.mock("./state-renderer", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./state-renderer")>();
  class FakeStateRenderer {
    static preload = spies.preload;
    static prepare = spies.prepare;
    draw = spies.draw;
    updatePlayers = spies.updatePlayers;
    destroy = spies.destroy;
  }
  return { ...actual, StateRenderer: FakeStateRenderer };
});

vi.mock("./shared-camera", () => ({
  createSharedCameraController: () => ({
    reset: spies.cameraReset,
    update: () => ({
      x: 0,
      y: 0,
      zoom: 1,
      separation: {
        visible: false,
        directionX: 0,
        directionY: 0,
        distance: 0,
        edgeX: 0,
        edgeY: 0
      }
    }),
    setReducedMotion: vi.fn()
  })
}));

vi.mock("./separation-indicator-renderer", () => ({
  SeparationIndicatorRenderer: class {
    draw = vi.fn();
    destroy = vi.fn();
  }
}));

import Phaser from "phaser";
import { computeLevelHash, getLevel } from "@forest-ice-fire/shared";
import { GameplayScene } from "./gameplay-scene";

function makeScene(snapshot: ReturnType<typeof makeSnapshot>): GameplayScene {
  const scene = new GameplayScene();
  const store = {
    getState: () => ({
      snapshot,
      room: { players: [{ playerId: "p1", character: "fire-kenney" }] },
      localPlayerId: "p1"
    })
  };
  Object.assign(scene, {
    events: new Phaser.Events.EventEmitter(),
    registry: { get: (key: string) => (key === "store" ? store : undefined) },
    scale: { on: vi.fn(), off: vi.fn() },
    cameras: {
      main: { width: 960, height: 540, setZoom: vi.fn(), centerOn: vi.fn() }
    },
    add: {
      text: vi.fn(() => ({
        setAlpha() {
          return this;
        }
      }))
    }
  });
  return scene;
}

function makeSnapshot() {
  const level = getLevel("forest-01").level;
  return {
    protocolVersion: 1,
    roomId: "room",
    runId: "run",
    levelAttemptId: "attempt",
    levelId: "forest-01",
    levelHash: computeLevelHash(level),
    serverTick: 10,
    phase: "playing",
    countdownTicks: 0,
    players: [
      {
        playerId: "p1",
        x: 100,
        y: 100,
        vx: 0,
        vy: 0,
        facing: 1,
        grounded: true,
        alive: true,
        deaths: 0,
        invulnerableTicks: 0,
        ackInputSeq: 0,
        connectionEpoch: 1
      }
    ],
    collectedGemIds: [],
    activatedCheckpointIds: [],
    exitHoldTicks: [0, 0],
    lastEventSeq: 0,
    pausedByPlayerId: null
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: vi.fn(() => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn()
    }))
  });
});

describe("GameplayScene restart", () => {
  it("redraws the static scene after shutdown and a new match on the same level", () => {
    const snapshot = makeSnapshot();
    const scene = makeScene(snapshot);

    scene.create();
    scene.update(0, 16);
    expect(spies.draw).toHaveBeenCalledTimes(1);
    expect(spies.draw).toHaveBeenLastCalledWith(
      expect.objectContaining({
        level: getLevel("forest-01").level,
        collectedGemIds: [],
        activatedCheckpointIds: []
      })
    );

    scene.events.emit(Phaser.Scenes.Events.SHUTDOWN);
    expect(spies.destroy).toHaveBeenCalledTimes(1);

    // A second match on the same level must redraw the static art instead of reusing the stale hash.
    scene.create();
    scene.update(0, 16);
    expect(spies.draw).toHaveBeenCalledTimes(2);
  });
});
