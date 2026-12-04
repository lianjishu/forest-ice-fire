import { describe, expect, it } from "vitest";
import { parseClientEvent } from "../protocol/client-events.js";
import { RoomCreateRequestSchema, PlayerInputSchema } from "../schemas/client-events.js";
import { ProtocolErrorSchema, GameSnapshotSchema } from "../schemas/server-events.js";
import { PROTOCOL_VERSION } from "../protocol/constants.js";
import { LEVELS, VALIDATED_LEVELS } from "./index.js";
import { hasAllElementGems } from "./gems.js";
import { computeLevelHash, validateLevel } from "./validation.js";
import { measureJumpMetrics } from "../simulation/jump-metrics.js";
import { fromFixedPoint } from "../simulation/fixed-point.js";
import { DEFAULT_CHARACTER_TUNING } from "../tuning/character.js";
import type { Level, Platform } from "./schema.js";

const validCreatePayload = {
  protocolVersion: PROTOCOL_VERSION,
  displayName: "Player",
  preferredElement: "fire"
};

describe("protocol schemas", () => {
  it("accepts valid client events", () => {
    expect(RoomCreateRequestSchema.parse(validCreatePayload).displayName).toBe("Player");
    expect(
      parseClientEvent("player:input", {
        protocolVersion: PROTOCOL_VERSION,
        roomId: "room-1",
        playerId: "player-1",
        connectionEpoch: 0,
        inputSeq: 1,
        axis: -1,
        jumpHeld: true,
        jumpPressId: 1
      }).inputSeq
    ).toBe(1);
  });

  it("rejects unknown fields and invalid values", () => {
    expect(RoomCreateRequestSchema.safeParse({ ...validCreatePayload, position: 10 }).success).toBe(
      false
    );
    expect(PlayerInputSchema.safeParse({ ...validCreatePayload, inputSeq: -1 }).success).toBe(
      false
    );
    expect(
      ProtocolErrorSchema.safeParse({
        protocolVersion: PROTOCOL_VERSION,
        code: "RATE_LIMITED",
        message: "slow down",
        retryable: true
      }).success
    ).toBe(true);
  });

  it("rejects snapshots with an invalid phase or player count", () => {
    expect(
      GameSnapshotSchema.safeParse({
        protocolVersion: PROTOCOL_VERSION,
        roomId: "room",
        runId: "run",
        levelAttemptId: "attempt",
        levelId: "forest-01",
        levelHash: "0123456789abcdef",
        serverTick: 1,
        phase: "hacked",
        countdownTicks: 0,
        players: [],
        collectedGemIds: [],
        activatedCheckpointIds: [],
        exitHoldTicks: [0, 0],
        lastEventSeq: 0,
        pausedByPlayerId: null
      }).success
    ).toBe(false);
  });
});

describe("element gem completion", () => {
  it("requires every matching gem and ignores gems from the other element", () => {
    const level = structuredClone(LEVELS[0]) as Level;
    const fireGemIds = level.gems.filter((gem) => gem.element === "fire").map((gem) => gem.id);
    const iceGemIds = level.gems.filter((gem) => gem.element === "ice").map((gem) => gem.id);

    expect(hasAllElementGems(level, "fire", [...fireGemIds, ...iceGemIds])).toBe(true);
    expect(hasAllElementGems(level, "ice", [...fireGemIds, ...iceGemIds])).toBe(true);
    expect(hasAllElementGems(level, "fire", fireGemIds.slice(0, -1))).toBe(false);
    expect(hasAllElementGems(level, "ice", iceGemIds.slice(0, -1))).toBe(false);
    expect(hasAllElementGems(level, "fire", iceGemIds)).toBe(false);
  });
});

describe("level data", () => {
  it("contains three valid levels with stable hashes", () => {
    expect(LEVELS).toHaveLength(3);
    for (const entry of VALIDATED_LEVELS) {
      expect(validateLevel(entry.level)).toEqual([]);
      expect(entry.hash).toMatch(/^[a-f0-9]{16}$/);
      expect(computeLevelHash(entry.level)).toBe(entry.hash);
    }
  });

  it("detects duplicate ids and buried required objects", () => {
    const broken = structuredClone(LEVELS[0]) as Level;
    broken.gems[0]!.id = broken.platforms[0]!.id;
    broken.gems[1]!.x = broken.platforms[0]!.x + 8;
    broken.gems[1]!.y = broken.platforms[0]!.y + 8;
    const codes = validateLevel(broken).map((issue) => issue.code);
    expect(codes).toContain("DUPLICATE_ID");
    expect(codes).toContain("BURIED_OBJECT");
  });

  it("detects unreachable required content", () => {
    const broken = structuredClone(LEVELS[0]) as Level;
    broken.gems[0]!.x = 2520;
    broken.gems[0]!.y = 40;
    expect(validateLevel(broken).some((issue) => issue.code === "UNREACHABLE_CONTENT")).toBe(true);
  });
});

function makeRouteLevel(gap: number, rise: number, targetOneWay = false): Level {
  const start: Platform = {
    id: "route-start",
    x: 0,
    y: 400,
    width: 200,
    height: 32,
    oneWay: false,
    material: "stone"
  };
  const targetY = start.y - rise;
  const target: Platform = {
    id: "route-target",
    x: start.x + start.width + gap,
    y: targetY,
    width: 200,
    height: 32,
    oneWay: targetOneWay,
    material: "wood"
  };
  return {
    id: "synthetic-route",
    theme: "forest",
    version: 1,
    worldWidth: 1000,
    worldHeight: 720,
    spawns: {
      fire: { x: 40, y: start.y - 30 },
      ice: { x: 80, y: start.y - 30 }
    },
    platforms: [start, target],
    hazards: [],
    gems: [
      { id: "route-fire-gem", element: "fire", x: target.x + 20, y: target.y - 28 },
      { id: "route-ice-gem", element: "ice", x: target.x + 60, y: target.y - 28 }
    ],
    checkpoints: [],
    exits: [
      {
        id: "route-fire-exit",
        element: "fire",
        x: target.x + 100,
        y: target.y - 72,
        width: 48,
        height: 72
      },
      {
        id: "route-ice-exit",
        element: "ice",
        x: target.x + 152,
        y: target.y - 72,
        width: 48,
        height: 72
      }
    ],
    decorations: [],
    teachingHints: [],
    suggestedPacing: "tutorial"
  };
}

function unreachableObjectIds(level: Level): string[] {
  return validateLevel(level)
    .filter((issue) => issue.code === "UNREACHABLE_CONTENT" && issue.objectId)
    .map((issue) => issue.objectId!);
}

describe("measured level reachability", () => {
  const metrics = measureJumpMetrics();
  const bodyHeightPx = fromFixedPoint(DEFAULT_CHARACTER_TUNING.bodyHeight);

  describe.each(LEVELS)("$id", (level) => {
    const requiredObjects = [...level.gems, ...level.checkpoints, ...level.exits];

    it.each(requiredObjects)("keeps $id reachable", (object) => {
      expect(unreachableObjectIds(level)).not.toContain(object.id);
    });

    it("reports a gem moved above the measured access envelope", () => {
      const broken = structuredClone(level) as Level;
      broken.gems[0]!.y = 0;
      expect(unreachableObjectIds(broken)).toContain(broken.gems[0]!.id);
    });
  });

  it("accepts a gap inside the measured reach boundary", () => {
    const level = makeRouteLevel(Math.floor(metrics.horizontalReachPx) - 1, 0);
    expect(unreachableObjectIds(level)).toEqual([]);
  });

  it("reports the target object id when the gap exceeds measured reach", () => {
    const level = makeRouteLevel(Math.floor(metrics.horizontalReachPx), 0);
    expect(unreachableObjectIds(level)).toContain("route-fire-gem");
  });

  it("accepts a rise inside the measured apex boundary", () => {
    const level = makeRouteLevel(0, Math.floor(metrics.apexPx) - 1);
    level.gems[0]!.y = level.platforms[1]!.y - 112;
    expect(unreachableObjectIds(level)).toEqual([]);
  });

  it("reports the target object id when the rise exceeds measured apex", () => {
    const level = makeRouteLevel(0, Math.floor(metrics.apexPx));
    level.gems[0]!.y = level.platforms[1]!.y - 112;
    expect(unreachableObjectIds(level)).toContain("route-fire-gem");
  });

  it("allows landing on a one-way target platform", () => {
    const level = makeRouteLevel(64, 64, true);
    expect(unreachableObjectIds(level)).toEqual([]);
  });

  it("allows a downward route", () => {
    const level = makeRouteLevel(64, -200);
    expect(unreachableObjectIds(level)).toEqual([]);
  });

  it("uses body height plus apex for vertical content access", () => {
    const reachable = makeRouteLevel(0, 0);
    const gem = reachable.gems[0]!;
    gem.y = reachable.platforms[1]!.y - Math.floor(metrics.apexPx + bodyHeightPx) - 12;
    expect(unreachableObjectIds(reachable)).not.toContain(gem.id);

    gem.y -= 1;
    expect(unreachableObjectIds(reachable)).toContain(gem.id);
  });
});
