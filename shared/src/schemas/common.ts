import { z } from "zod";
import {
  MAX_DISPLAY_NAME_LENGTH,
  MAX_LEVEL_ID_LENGTH,
  MAX_ROOM_ID_LENGTH,
  PROTOCOL_VERSION,
  ROOM_CODE_LENGTH
} from "../protocol/constants.js";

export const ElementSchema = z.enum(["fire", "ice"]);
export type Element = z.infer<typeof ElementSchema>;

export const CharacterSchema = z.enum([
  "fire-kenney",
  "fire-female",
  "fire-3d",
  "ice-kenney",
  "ice-adventurer",
  "ice-3d"
]);
export type Character = z.infer<typeof CharacterSchema>;

export const CHARACTERS: readonly Character[] = CharacterSchema.options;

/** Each character belongs to exactly one element; picking a character picks its element. */
export const CHARACTER_ELEMENT: Record<Character, Element> = {
  "fire-kenney": "fire",
  "fire-female": "fire",
  "fire-3d": "fire",
  "ice-kenney": "ice",
  "ice-adventurer": "ice",
  "ice-3d": "ice"
};

export const DEFAULT_CHARACTER_BY_ELEMENT: Record<Element, Character> = {
  fire: "fire-kenney",
  ice: "ice-kenney"
};

export function defaultCharacterForElement(element: Element): Character {
  return DEFAULT_CHARACTER_BY_ELEMENT[element];
}

export function elementForCharacter(character: Character): Element {
  return CHARACTER_ELEMENT[character];
}

export const RoomPhaseSchema = z.enum([
  "waiting",
  "ready",
  "countdown",
  "playing",
  "paused",
  "level-cleared",
  "completed",
  "aborted"
]);
export type RoomPhase = z.infer<typeof RoomPhaseSchema>;

export const ConnectionStateSchema = z.enum(["connected", "reconnecting", "disconnected"]);
export type ConnectionState = z.infer<typeof ConnectionStateSchema>;

export const PlayerIdSchema = z.string().min(1).max(MAX_ROOM_ID_LENGTH);
export const RoomIdSchema = z.string().min(1).max(MAX_ROOM_ID_LENGTH);
export const RunIdSchema = z.string().min(1).max(MAX_ROOM_ID_LENGTH);
export const LevelAttemptIdSchema = z.string().min(1).max(MAX_ROOM_ID_LENGTH);
export const LevelIdSchema = z.string().min(1).max(MAX_LEVEL_ID_LENGTH);
export const RoomCodeSchema = z.string().regex(new RegExp(`^[A-Z0-9]{${ROOM_CODE_LENGTH}}$`));
export const DisplayNameSchema = z.string().trim().min(1).max(MAX_DISPLAY_NAME_LENGTH);
export const ReconnectTokenSchema = z.string().min(16).max(256);
export const LevelHashSchema = z.string().regex(/^[a-f0-9]{16,64}$/);

export const ProtocolVersionSchema = z.literal(PROTOCOL_VERSION);
export const SeqSchema = z.number().int().min(0).max(2_147_483_647);
export const TickSchema = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
export const WorldCoordinateSchema = z.number().finite().min(-1_000_000).max(1_000_000);
export const VelocitySchema = z.number().finite().min(-10_000).max(10_000);

export const EnvelopeSchema = z.strictObject({
  protocolVersion: ProtocolVersionSchema
});
export type Envelope = z.infer<typeof EnvelopeSchema>;

export const ReconnectTokenResponseSchema = z.strictObject({
  reconnectToken: ReconnectTokenSchema
});
