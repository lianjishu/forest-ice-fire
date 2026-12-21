import { describe, expect, it } from "vitest";
import type { RenderPlayer } from "./render-state";
import {
  WALK_FRAME_DISTANCE,
  deriveEvents,
  kenneyPose,
  runRate,
  stripFrameAt,
  stripPoseFor
} from "./character-sprite";

function player(overrides: Partial<RenderPlayer> = {}): RenderPlayer {
  return {
    playerId: "p1",
    x: 100,
    y: 600,
    vx: 0,
    vy: 0,
    grounded: true,
    character: "fire-female",
    element: "fire",
    facing: 1,
    alive: true,
    invulnerable: false,
    local: true,
    ...overrides
  };
}

describe("character events", () => {
  it("infers jump, land and stop from consecutive snapshots", () => {
    const grounded = player();
    const jumping = player({ grounded: false, vy: -200, y: 598 });
    expect(deriveEvents(grounded, jumping)).toMatchObject({ jump: true, land: false });
    const falling = player({ grounded: false, vy: 120, y: 590 });
    expect(deriveEvents(jumping, falling)).toMatchObject({ jump: false, land: false });
    const landed = player({ grounded: true, vx: 0 });
    expect(deriveEvents(falling, landed)).toMatchObject({ land: true });
    const walking = player({ vx: 220, x: 110 });
    const stopped = player({ vx: 0, x: 112 });
    expect(deriveEvents(walking, stopped)).toMatchObject({ stopped: true });
    // Walking off a ledge is a fall, not a jump.
    expect(deriveEvents(grounded, player({ grounded: false, vy: 10 }))).toMatchObject({
      jump: false
    });
  });

  it("reports death, respawn and teleport", () => {
    const alive = player();
    const dead = player({ alive: false });
    expect(deriveEvents(alive, dead)).toMatchObject({ died: true, respawned: false });
    expect(deriveEvents(dead, alive)).toMatchObject({ respawned: true, died: false });
    expect(deriveEvents(player({ x: 100 }), player({ x: 300 }))).toMatchObject({
      respawned: true,
      jump: false,
      land: false
    });
    expect(deriveEvents(null, alive)).toEqual({
      jump: false,
      land: false,
      stopped: false,
      died: false,
      respawned: false
    });
  });
});

describe("kenney poses", () => {
  it("uses the five original poses with a 140 ms walk cycle", () => {
    expect(kenneyPose(player(), 0)).toBe("stand");
    expect(kenneyPose(player({ vx: 100 }), 0)).toBe("walk1");
    expect(kenneyPose(player({ vx: 100 }), 140)).toBe("walk2");
    expect(kenneyPose(player({ grounded: false, vy: -50 }), 0)).toBe("jump");
    expect(kenneyPose(player({ grounded: false, vy: 50 }), 0)).toBe("fall");
  });
});

describe("option-A walk cycle", () => {
  it("holds each walking pose for about 20 world pixels", () => {
    expect(WALK_FRAME_DISTANCE).toBeCloseTo(20.3125, 4);
  });
});

describe("3D strips", () => {
  const idle = { frames: 16, fps: 12 };
  const run = { frames: 16, fps: 24 };

  it("picks idle, run, jump and fall from the snapshot", () => {
    expect(stripPoseFor(player())).toBe("idle");
    expect(stripPoseFor(player({ vx: 100 }))).toBe("run");
    expect(stripPoseFor(player({ grounded: false, vy: -1 }))).toBe("jump");
    expect(stripPoseFor(player({ grounded: false, vy: 1 }))).toBe("fall");
  });

  it("loops idle frames on the metadata clock and freezes jump/fall", () => {
    expect(stripFrameAt(0, idle, "idle", 0)).toBe(0);
    expect(stripFrameAt(90, idle, "idle", 0)).toBe(1);
    expect(stripFrameAt(1000, idle, "idle", 0)).toBe(12);
    expect(stripFrameAt(1400, idle, "idle", 0)).toBe(0);
    expect(stripFrameAt(500, idle, "jump", 0)).toBe(0);
    expect(stripFrameAt(500, idle, "fall", 0)).toBe(0);
  });

  it("scales the run rate with speed and clamps it to 0.45..1.8", () => {
    expect(runRate(0)).toBe(0.45);
    expect(runRate(110)).toBeCloseTo(0.9, 5);
    expect(runRate(220)).toBe(1.8);
    expect(runRate(-500)).toBe(1.8);
    expect(stripFrameAt(1000, run, "run", 0)).toBe(10);
    expect(stripFrameAt(1000, run, "run", 220)).toBe(11);
  });
});
