import { describe, expect, it, vi } from "vitest";
vi.mock("phaser", () => ({
  default: {
    Scenes: { START: 2, LOADING: 3, CREATING: 4, RUNNING: 5, PAUSED: 6, SLEEPING: 7, SHUTDOWN: 8 }
  }
}));
import Phaser from "phaser";
import { syncManagedScene } from "./scene-sync";

interface SceneHarness {
  key: string;
  status: number;
  manager: Phaser.Scenes.SceneManager;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
  resume: ReturnType<typeof vi.fn>;
  wake: ReturnType<typeof vi.fn>;
}

function makeHarness(initial: Record<string, number>): SceneHarness {
  const scenes = Object.entries(initial).map(([key, status]) => ({
    key,
    status,
    sys: { settings: { status } },
    scene: { key }
  }));
  const start = vi.fn();
  const stop = vi.fn(
    (scene: { key: string; status: number; sys?: { settings: { status: number } } }) => {
      scene.status = Phaser.Scenes.SHUTDOWN;
      if (scene.sys) scene.sys.settings.status = Phaser.Scenes.SHUTDOWN;
    }
  );
  const resume = vi.fn((key: string) => {
    const scene = scenes.find((candidate) => candidate.key === key);
    if (scene) scene.status = Phaser.Scenes.RUNNING;
  });
  const wake = vi.fn((key: string) => {
    const scene = scenes.find((candidate) => candidate.key === key);
    if (scene) scene.status = Phaser.Scenes.RUNNING;
  });
  const manager = {
    getScene: (key: string) => scenes.find((scene) => scene.key === key) ?? null,
    getScenes: () => scenes,
    isActive: (sceneOrKey: string | { status: number }) => {
      const status =
        typeof sceneOrKey === "string"
          ? scenes.find((scene) => scene.key === sceneOrKey)?.status
          : sceneOrKey.status;
      return status === Phaser.Scenes.RUNNING;
    },
    isPaused: (sceneOrKey: string | { status: number }) => {
      const status =
        typeof sceneOrKey === "string"
          ? scenes.find((scene) => scene.key === sceneOrKey)?.status
          : sceneOrKey.status;
      return status === Phaser.Scenes.PAUSED;
    },
    isSleeping: (key: string) =>
      scenes.find((scene) => scene.key === key)?.status === Phaser.Scenes.SLEEPING,
    start,
    stop,
    resume,
    wake
  } as unknown as Phaser.Scenes.SceneManager;
  return { key: "gameplay", status: Phaser.Scenes.RUNNING, manager, start, stop, resume, wake };
}

describe("syncManagedScene", () => {
  it.each([Phaser.Scenes.START, Phaser.Scenes.LOADING, Phaser.Scenes.CREATING])(
    "does not restart or stop a target still pending at status %i",
    (status) => {
      const harness = makeHarness({ gameplay: status, lobby: Phaser.Scenes.RUNNING });
      syncManagedScene(harness.manager, "gameplay");
      syncManagedScene(harness.manager, "gameplay");
      expect(harness.stop).toHaveBeenCalledTimes(1);
      expect(harness.stop).toHaveBeenCalledWith(expect.objectContaining({ key: "lobby" }));
      expect(harness.start).not.toHaveBeenCalled();
      expect(harness.resume).not.toHaveBeenCalled();
      expect(harness.wake).not.toHaveBeenCalled();
    }
  );

  it.each([Phaser.Scenes.START, Phaser.Scenes.LOADING, Phaser.Scenes.CREATING])(
    "stops a non-target scene still pending at status %i so it never creates or runs",
    (status) => {
      const harness = makeHarness({ gameplay: Phaser.Scenes.SHUTDOWN, "room-preview": status });
      syncManagedScene(harness.manager, "gameplay");
      expect(harness.stop).toHaveBeenCalledTimes(1);
      expect(harness.stop).toHaveBeenCalledWith(expect.objectContaining({ key: "room-preview" }));
      expect(harness.manager.getScene("room-preview")!.sys.settings.status).toBe(
        Phaser.Scenes.SHUTDOWN
      );
      expect(harness.start).toHaveBeenCalledWith("gameplay");
    }
  );

  it("resumes a paused target after stopping the previous screen", () => {
    const harness = makeHarness({
      gameplay: Phaser.Scenes.PAUSED,
      "room-preview": Phaser.Scenes.RUNNING
    });
    syncManagedScene(harness.manager, "gameplay");
    expect(harness.stop).toHaveBeenCalledWith(expect.objectContaining({ key: "room-preview" }));
    expect(harness.resume).toHaveBeenCalledWith("gameplay");
    expect(harness.start).not.toHaveBeenCalled();
  });

  it("wakes a sleeping target and stops other paused scenes", () => {
    const harness = makeHarness({
      gameplay: Phaser.Scenes.SLEEPING,
      "room-preview": Phaser.Scenes.PAUSED
    });
    syncManagedScene(harness.manager, "gameplay");
    expect(harness.stop).toHaveBeenCalledWith(expect.objectContaining({ key: "room-preview" }));
    expect(harness.wake).toHaveBeenCalledWith("gameplay");
    expect(harness.start).not.toHaveBeenCalled();
  });

  it("starts a stopped target once when store synchronization repeats", () => {
    const harness = makeHarness({ gameplay: Phaser.Scenes.SHUTDOWN });
    syncManagedScene(harness.manager, "gameplay");
    expect(harness.start).toHaveBeenCalledTimes(1);
    expect(harness.start).toHaveBeenCalledWith("gameplay");
    const target = harness.manager.getScene("gameplay")!;
    target.sys.settings.status = Phaser.Scenes.LOADING;
    syncManagedScene(harness.manager, "gameplay");
    expect(harness.start).toHaveBeenCalledTimes(1);
  });

  it("leaves an already running target untouched", () => {
    const harness = makeHarness({ gameplay: Phaser.Scenes.RUNNING });
    syncManagedScene(harness.manager, "gameplay");
    expect(harness.start).not.toHaveBeenCalled();
    expect(harness.stop).not.toHaveBeenCalled();
    expect(harness.resume).not.toHaveBeenCalled();
    expect(harness.wake).not.toHaveBeenCalled();
  });
});
