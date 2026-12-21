import { z } from "zod";
import {
  CharacterSchema,
  ElementSchema,
  RoomCodeSchema,
  ReconnectTokenSchema,
  DisplayNameSchema,
  ProtocolVersionSchema
} from "./common.js";

export const RoomCreateRequestSchema = z.strictObject({
  protocolVersion: ProtocolVersionSchema,
  displayName: DisplayNameSchema,
  preferredElement: ElementSchema,
  preferredCharacter: CharacterSchema.optional()
});
export type RoomCreateRequest = z.infer<typeof RoomCreateRequestSchema>;

export const RoomJoinRequestSchema = z.strictObject({
  protocolVersion: ProtocolVersionSchema,
  roomCode: RoomCodeSchema,
  displayName: DisplayNameSchema,
  preferredElement: ElementSchema,
  preferredCharacter: CharacterSchema.optional(),
  reconnectToken: ReconnectTokenSchema.optional()
});
export type RoomJoinRequest = z.infer<typeof RoomJoinRequestSchema>;

export const RoomLeaveRequestSchema = z.strictObject({
  protocolVersion: ProtocolVersionSchema,
  roomId: z.string().min(1).max(64)
});
export type RoomLeaveRequest = z.infer<typeof RoomLeaveRequestSchema>;

export const RoomSelectCharacterRequestSchema = z.strictObject({
  protocolVersion: ProtocolVersionSchema,
  roomId: z.string().min(1).max(64),
  character: CharacterSchema
});
export type RoomSelectCharacterRequest = z.infer<typeof RoomSelectCharacterRequestSchema>;

/** Legacy event kept for backward compatibility; maps to the element's default character. */
export const RoomSelectElementRequestSchema = z.strictObject({
  protocolVersion: ProtocolVersionSchema,
  roomId: z.string().min(1).max(64),
  element: ElementSchema
});
export type RoomSelectElementRequest = z.infer<typeof RoomSelectElementRequestSchema>;

export const RoomReadyRequestSchema = z.strictObject({
  protocolVersion: ProtocolVersionSchema,
  roomId: z.string().min(1).max(64),
  ready: z.boolean()
});
export type RoomReadyRequest = z.infer<typeof RoomReadyRequestSchema>;

export const PlayerInputSchema = z.strictObject({
  protocolVersion: ProtocolVersionSchema,
  roomId: z.string().min(1).max(64),
  playerId: z.string().min(1).max(64),
  connectionEpoch: z.number().int().min(0).max(2_147_483_647),
  inputSeq: z.number().int().min(0).max(2_147_483_647),
  axis: z.number().int().min(-1).max(1),
  jumpHeld: z.boolean(),
  jumpPressId: z.number().int().min(0).max(2_147_483_647)
});
export type PlayerInput = z.infer<typeof PlayerInputSchema>;

export const PauseRequestSchema = z.strictObject({
  protocolVersion: ProtocolVersionSchema,
  roomId: z.string().min(1).max(64)
});
export type PauseRequest = z.infer<typeof PauseRequestSchema>;

export const MatchRestartRequestSchema = z.strictObject({
  protocolVersion: ProtocolVersionSchema,
  roomId: z.string().min(1).max(64),
  confirm: z.boolean()
});
export type MatchRestartRequest = z.infer<typeof MatchRestartRequestSchema>;

export const SyncPingSchema = z.strictObject({
  protocolVersion: ProtocolVersionSchema,
  clientTime: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER)
});
export type SyncPing = z.infer<typeof SyncPingSchema>;

export const SyncResyncRequestSchema = z.strictObject({
  protocolVersion: ProtocolVersionSchema,
  roomId: z.string().min(1).max(64),
  reason: z.enum(["initial", "input-gap", "expired-snapshot", "event-gap", "manual"])
});
export type SyncResyncRequest = z.infer<typeof SyncResyncRequestSchema>;
