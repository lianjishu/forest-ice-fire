import { z } from "zod";
import {
  CharacterSchema,
  ConnectionStateSchema,
  ElementSchema,
  LevelAttemptIdSchema,
  LevelHashSchema,
  LevelIdSchema,
  PlayerIdSchema,
  ProtocolVersionSchema,
  RoomIdSchema,
  RoomPhaseSchema,
  RunIdSchema,
  SeqSchema,
  TickSchema,
  VelocitySchema,
  WorldCoordinateSchema
} from "./common.js";

export const RoomPlayerSchema = z.strictObject({
  playerId: PlayerIdSchema,
  displayName: z.string().min(1).max(24),
  element: ElementSchema,
  character: CharacterSchema,
  ready: z.boolean(),
  connectionState: ConnectionStateSchema,
  connectionEpoch: z.number().int().min(0).max(2_147_483_647)
});
export type RoomPlayer = z.infer<typeof RoomPlayerSchema>;

export const RoomStateSchema = z
  .strictObject({
    protocolVersion: ProtocolVersionSchema,
    roomId: RoomIdSchema,
    roomCode: z.string().regex(/^[A-Z0-9]{6}$/),
    revision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    phase: RoomPhaseSchema,
    hostPlayerId: PlayerIdSchema,
    levelId: LevelIdSchema.nullable(),
    players: z.array(RoomPlayerSchema).min(1).max(2),
    restartConfirmedPlayerIds: z.array(PlayerIdSchema).max(2),
    reconnectCountdownMs: z.number().int().min(0).max(60_000).nullable()
  })
  .refine(
    (room) =>
      new Set(room.restartConfirmedPlayerIds).size === room.restartConfirmedPlayerIds.length,
    {
      message: "Restart confirmations must contain unique player ids",
      path: ["restartConfirmedPlayerIds"]
    }
  );
export type RoomState = z.infer<typeof RoomStateSchema>;

export const ReconnectGrantedSchema = z.strictObject({
  protocolVersion: ProtocolVersionSchema,
  roomId: RoomIdSchema,
  playerId: PlayerIdSchema,
  connectionEpoch: z.number().int().min(0).max(2_147_483_647),
  reconnectToken: z.string().min(16).max(256)
});
export type ReconnectGranted = z.infer<typeof ReconnectGrantedSchema>;

export const MatchStartedSchema = z.strictObject({
  protocolVersion: ProtocolVersionSchema,
  roomId: RoomIdSchema,
  runId: RunIdSchema,
  levelAttemptId: LevelAttemptIdSchema,
  levelId: LevelIdSchema,
  levelHash: LevelHashSchema,
  countdownTicks: z
    .number()
    .int()
    .min(0)
    .max(60 * 30)
});
export type MatchStarted = z.infer<typeof MatchStartedSchema>;

export const SnapshotPlayerSchema = z.strictObject({
  playerId: PlayerIdSchema,
  x: WorldCoordinateSchema,
  y: WorldCoordinateSchema,
  vx: VelocitySchema,
  vy: VelocitySchema,
  facing: z.union([z.literal(-1), z.literal(1)]),
  grounded: z.boolean(),
  alive: z.boolean(),
  deaths: z.number().int().min(0).max(2_147_483_647),
  invulnerableTicks: z.number().int().min(0).max(65_535),
  ackInputSeq: SeqSchema,
  connectionEpoch: z.number().int().min(0).max(2_147_483_647)
});
export type SnapshotPlayer = z.infer<typeof SnapshotPlayerSchema>;

export const GameSnapshotSchema = z.strictObject({
  protocolVersion: ProtocolVersionSchema,
  roomId: RoomIdSchema,
  runId: RunIdSchema,
  levelAttemptId: LevelAttemptIdSchema,
  levelId: LevelIdSchema,
  levelHash: LevelHashSchema,
  serverTick: TickSchema,
  phase: RoomPhaseSchema,
  countdownTicks: z
    .number()
    .int()
    .min(0)
    .max(60 * 30),
  players: z.array(SnapshotPlayerSchema).length(2),
  collectedGemIds: z.array(z.string().min(1).max(64)).max(64),
  activatedCheckpointIds: z.array(z.string().min(1).max(64)).max(32),
  exitHoldTicks: z.tuple([z.number().int().min(0).max(60), z.number().int().min(0).max(60)]),
  lastEventSeq: SeqSchema,
  pausedByPlayerId: PlayerIdSchema.nullable()
});
export type GameSnapshot = z.infer<typeof GameSnapshotSchema>;

export const GameFullStateSchema = GameSnapshotSchema.extend({
  reason: z.enum(["join", "reconnect", "level-start", "resync", "server-lag"])
});
export type GameFullState = z.infer<typeof GameFullStateSchema>;

export const GameEventBaseSchema = z.strictObject({
  protocolVersion: ProtocolVersionSchema,
  roomId: RoomIdSchema,
  runId: RunIdSchema,
  levelAttemptId: LevelAttemptIdSchema,
  eventSeq: SeqSchema,
  serverTick: TickSchema
});

export const GameEventSchema = z.discriminatedUnion("kind", [
  GameEventBaseSchema.extend({
    kind: z.literal("player-died"),
    playerId: PlayerIdSchema,
    cause: z.enum(["hazard", "fall", "remote-resync"])
  }),
  GameEventBaseSchema.extend({
    kind: z.literal("player-respawned"),
    playerId: PlayerIdSchema,
    checkpointId: z.string().min(1).max(64).nullable()
  }),
  GameEventBaseSchema.extend({
    kind: z.literal("gem-collected"),
    playerId: PlayerIdSchema,
    gemId: z.string().min(1).max(64)
  }),
  GameEventBaseSchema.extend({
    kind: z.literal("checkpoint-activated"),
    playerId: PlayerIdSchema,
    checkpointId: z.string().min(1).max(64)
  }),
  GameEventBaseSchema.extend({
    kind: z.literal("exit-armed"),
    playerId: PlayerIdSchema
  }),
  GameEventBaseSchema.extend({
    kind: z.literal("exit-disarmed"),
    playerId: PlayerIdSchema
  })
]);
export type GameEvent = z.infer<typeof GameEventSchema>;

export const MatchPausedSchema = z.strictObject({
  protocolVersion: ProtocolVersionSchema,
  roomId: RoomIdSchema,
  runId: RunIdSchema,
  pausedByPlayerId: PlayerIdSchema,
  serverTick: TickSchema
});
export type MatchPaused = z.infer<typeof MatchPausedSchema>;

export const MatchResumedSchema = z.strictObject({
  protocolVersion: ProtocolVersionSchema,
  roomId: RoomIdSchema,
  runId: RunIdSchema,
  resumedByPlayerId: PlayerIdSchema,
  serverTick: TickSchema
});
export type MatchResumed = z.infer<typeof MatchResumedSchema>;

export const MatchLevelClearedSchema = z.strictObject({
  protocolVersion: ProtocolVersionSchema,
  roomId: RoomIdSchema,
  runId: RunIdSchema,
  levelAttemptId: LevelAttemptIdSchema,
  levelId: LevelIdSchema,
  elapsedTicks: TickSchema,
  nextLevelId: LevelIdSchema.nullable()
});
export type MatchLevelCleared = z.infer<typeof MatchLevelClearedSchema>;

export const MatchCompletedSchema = z.strictObject({
  protocolVersion: ProtocolVersionSchema,
  roomId: RoomIdSchema,
  runId: RunIdSchema,
  elapsedTicks: TickSchema,
  totalDeaths: z.tuple([z.number().int().min(0), z.number().int().min(0)]),
  collectedGems: z.tuple([z.number().int().min(0), z.number().int().min(0)])
});
export type MatchCompleted = z.infer<typeof MatchCompletedSchema>;

export const MatchAbortedSchema = z.strictObject({
  protocolVersion: ProtocolVersionSchema,
  roomId: RoomIdSchema,
  runId: RunIdSchema,
  reason: z.enum(["player-left", "opponent-timeout", "server-shutdown"])
});
export type MatchAborted = z.infer<typeof MatchAbortedSchema>;

export const SyncPongSchema = z.strictObject({
  protocolVersion: ProtocolVersionSchema,
  clientTime: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  serverTime: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER)
});
export type SyncPong = z.infer<typeof SyncPongSchema>;

export const ProtocolErrorSchema = z.strictObject({
  protocolVersion: ProtocolVersionSchema,
  code: z.enum([
    "INVALID_PAYLOAD",
    "UNKNOWN_EVENT",
    "VERSION_MISMATCH",
    "ROOM_NOT_FOUND",
    "ROOM_FULL",
    "NOT_ROOM_MEMBER",
    "INVALID_STATE",
    "ELEMENT_TAKEN",
    "CHARACTER_TAKEN",
    "RATE_LIMITED",
    "STALE_EPOCH",
    "INPUT_SEQUENCE_GAP",
    "PAYLOAD_TOO_LARGE"
  ]),
  message: z.string().min(1).max(256),
  retryable: z.boolean()
});
export type ProtocolError = z.infer<typeof ProtocolErrorSchema>;
