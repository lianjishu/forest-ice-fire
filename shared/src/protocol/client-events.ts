import { z } from "zod";
import {
  MatchRestartRequestSchema,
  PauseRequestSchema,
  PlayerInputSchema,
  RoomCreateRequestSchema,
  RoomJoinRequestSchema,
  RoomLeaveRequestSchema,
  RoomReadyRequestSchema,
  RoomSelectCharacterRequestSchema,
  RoomSelectElementRequestSchema,
  SyncPingSchema,
  SyncResyncRequestSchema
} from "../schemas/client-events.js";

export const clientEventSchemas = {
  "room:create": RoomCreateRequestSchema,
  "room:join": RoomJoinRequestSchema,
  "room:leave": RoomLeaveRequestSchema,
  "room:select-character": RoomSelectCharacterRequestSchema,
  "room:select-element": RoomSelectElementRequestSchema,
  "room:ready": RoomReadyRequestSchema,
  "player:input": PlayerInputSchema,
  "pause:request": PauseRequestSchema,
  "match:restart-request": MatchRestartRequestSchema,
  "sync:ping": SyncPingSchema,
  "sync:resync-request": SyncResyncRequestSchema
} as const;

export type ClientEventName = keyof typeof clientEventSchemas;
export type ClientEventPayloads = {
  [K in ClientEventName]: z.infer<(typeof clientEventSchemas)[K]>;
};

export function isClientEventName(event: string): event is ClientEventName {
  return Object.hasOwn(clientEventSchemas, event);
}

export function parseClientEvent<K extends ClientEventName>(
  event: K,
  payload: unknown
): ClientEventPayloads[K] {
  return clientEventSchemas[event].parse(payload) as ClientEventPayloads[K];
}

export type ClientToServerEvents = {
  [K in ClientEventName]: (payload: ClientEventPayloads[K]) => void;
};
