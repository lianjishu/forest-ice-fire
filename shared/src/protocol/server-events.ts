import {
  MatchAbortedSchema,
  MatchCompletedSchema,
  MatchLevelClearedSchema,
  MatchPausedSchema,
  MatchResumedSchema,
  MatchStartedSchema,
  ProtocolErrorSchema,
  ReconnectGrantedSchema,
  RoomStateSchema,
  SyncPongSchema,
  GameEventSchema,
  GameFullStateSchema,
  GameSnapshotSchema
} from "../schemas/server-events.js";
import { PROTOCOL_VERSION } from "./constants.js";
import { z } from "zod";

export const ProtocolHelloSchema = z.strictObject({
  protocolVersion: z.literal(PROTOCOL_VERSION),
  socketId: z.string().min(1).max(64),
  serverTime: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  transports: z.array(z.string()).min(1).max(4)
});
export type ProtocolHello = z.infer<typeof ProtocolHelloSchema>;

export const serverEventSchemas = {
  "protocol:hello": ProtocolHelloSchema,
  "protocol:error": ProtocolErrorSchema,
  "room:state": RoomStateSchema,
  "room:credentials": ReconnectGrantedSchema,
  "room:reconnected": ReconnectGrantedSchema,
  "match:started": MatchStartedSchema,
  "game:snapshot": GameSnapshotSchema,
  "game:event": GameEventSchema,
  "game:full-state": GameFullStateSchema,
  "match:paused": MatchPausedSchema,
  "match:resumed": MatchResumedSchema,
  "match:level-cleared": MatchLevelClearedSchema,
  "match:completed": MatchCompletedSchema,
  "match:aborted": MatchAbortedSchema,
  "sync:pong": SyncPongSchema
} as const;

export type ServerEventName = keyof typeof serverEventSchemas;
export type ServerEventPayloads = {
  [K in ServerEventName]: z.infer<(typeof serverEventSchemas)[K]>;
};

export function parseServerEvent<K extends ServerEventName>(
  event: K,
  payload: unknown
): ServerEventPayloads[K] {
  return serverEventSchemas[event].parse(payload) as ServerEventPayloads[K];
}

export type ServerToClientEvents = {
  [K in ServerEventName]: (payload: ServerEventPayloads[K]) => void;
};
