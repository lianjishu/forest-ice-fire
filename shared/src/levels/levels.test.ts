import { describe, expect, it } from "vitest";
import { parseClientEvent } from "../protocol/client-events.js";
import { RoomCreateRequestSchema, PlayerInputSchema } from "../schemas/client-events.js";
import { ProtocolErrorSchema, GameSnapshotSchema } from "../schemas/server-events.js";
import { LEVELS, VALIDATED_LEVELS } from "./index.js";
import { computeLevelHash, validateLevel } from "./validation.js";
import type { Level } from "./schema.js";

const validCreatePayload = {
  protocolVersion: 1,
  displayName: "Player",
  preferredElement: "fire"
};

describe("protocol schemas", () => {
  it("accepts valid client events", () => {
    expect(RoomCreateRequestSchema.parse(validCreatePayload).displayName).toBe("Player");
    expect(
      parseClientEvent("player:input", {
        protocolVersion: 1,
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
        protocolVersion: 1,
        code: "RATE_LIMITED",
        message: "slow down",
        retryable: true
      }).success
    ).toBe(true);
  });

  it("rejects snapshots with an invalid phase or player count", () => {
    expect(
      GameSnapshotSchema.safeParse({
        protocolVersion: 1,
        roomId: "room",
        runId: "run",
        levelAttemptId: "attempt",
        levelId: "forest-01",
        levelHash: "0123456789abcdef",
        serverTick: 1,
        phase: "hacked",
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
