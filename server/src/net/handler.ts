import { randomUUID } from "node:crypto";
import type { Server as SocketIoServer, Socket } from "socket.io";
import {
  INPUT_BUCKET_CAPACITY,
  MAX_CONNECTIONS_PER_IP,
  MAX_INPUT_PAYLOAD_BYTES,
  MAX_ROOM_REQUEST_PAYLOAD_BYTES,
  MAX_ROOMS_PER_IP,
  MAX_SCHEMA_ERRORS,
  PROTOCOL_VERSION,
  MAX_SOCKET_PAYLOAD_BYTES,
  MAX_INPUTS_PER_SECOND,
  ROOM_CREATE_PER_MINUTE,
  ROOM_REQUESTS_PER_MINUTE,
  SCHEMA_ERROR_WINDOW_MS,
  isClientEventName,
  parseClientEvent,
  parseServerEvent,
  type ClientEventName,
  type ClientEventPayloads,
  type ClientToServerEvents,
  type ServerEventName,
  type ServerEventPayloads,
  type ServerToClientEvents
} from "@forest-ice-fire/shared";
import { FixedStepScheduler } from "../game/scheduler.js";
import { RoomError, RoomManager, type RoomEmitter } from "../rooms/room.js";
import { resolveClientIp } from "./client-ip.js";
import { noopLogger, type NetworkLogger } from "./logging.js";
import { IpRateLimiter } from "./rate-limit.js";

/**
 * Control-plane events are cheap to send but some (resync) trigger a full-state
 * broadcast, so they get their own per-IP bucket. Normal play pings every 5 s
 * and rarely resyncs, so 30 tokens refilling at 1/s never interferes.
 */
export const CONTROL_BUCKET_CAPACITY = 30;
export const CONTROL_REFILL_PER_SECOND = 1;

const CONTROL_EVENTS = new Set<ClientEventName>([
  "sync:ping",
  "sync:resync-request",
  "pause:request",
  "match:restart-request",
  "room:select-character",
  "room:select-element",
  "room:ready",
  "room:leave"
]);

function isControlEvent(event: ClientEventName): boolean {
  return CONTROL_EVENTS.has(event);
}

interface Session {
  playerId: string;
  roomId: string | null;
  schemaErrors: number;
  schemaErrorWindowStartedAt: number;
}

export interface NetworkOptions {
  clock?: { now(): number };
  schedulerClock?: { now(): number };
  /**
   * Multiplier for the per-IP room create/join buckets and the per-IP owned-room cap.
   *
   * The Playwright suite opens several rooms from 127.0.0.1 within a minute, which the
   * production limits (2 creates and 10 requests per minute, 2 owned rooms) reject by
   * design. `index.ts` sets a large value only when FIF_E2E=1 is present; production and
   * every test that does not pass this option keep the default of 1 (no change).
   */
  roomRateLimitScale?: number;
  /** Resolve client identity from forwarded headers instead of the socket. */
  trustProxy?: boolean;
  /** Structured logger; defaults to a silent no-op for tests. */
  logger?: NetworkLogger;
}

type ParsedClientEvent = {
  [K in ClientEventName]: { event: K; payload: ClientEventPayloads[K] };
}[ClientEventName];

function parseClientRequest(event: ClientEventName, payload: unknown): ParsedClientEvent {
  switch (event) {
    case "room:create":
      return { event, payload: parseClientEvent(event, payload) };
    case "room:join":
      return { event, payload: parseClientEvent(event, payload) };
    case "room:leave":
      return { event, payload: parseClientEvent(event, payload) };
    case "room:select-character":
      return { event, payload: parseClientEvent(event, payload) };
    case "room:select-element":
      return { event, payload: parseClientEvent(event, payload) };
    case "room:ready":
      return { event, payload: parseClientEvent(event, payload) };
    case "player:input":
      return { event, payload: parseClientEvent(event, payload) };
    case "pause:request":
      return { event, payload: parseClientEvent(event, payload) };
    case "match:restart-request":
      return { event, payload: parseClientEvent(event, payload) };
    case "sync:ping":
      return { event, payload: parseClientEvent(event, payload) };
    case "sync:resync-request":
      return { event, payload: parseClientEvent(event, payload) };
  }
}

const ERROR_MESSAGES: Record<RoomError["code"], string> = {
  ROOM_NOT_FOUND: "Room not found",
  ROOM_FULL: "Room is full",
  NOT_ROOM_MEMBER: "Not a member of this room",
  INVALID_STATE: "Action is not valid in the current state",
  ELEMENT_TAKEN: "That element is already taken",
  CHARACTER_TAKEN: "That character is already taken",
  STALE_EPOCH: "Stale connection epoch",
  INPUT_SEQUENCE_GAP: "Input sequence gap; resynchronization required",
  RATE_LIMITED: "Too many requests"
};

export function installNetwork(
  io: SocketIoServer<ClientToServerEvents, ServerToClientEvents>,
  options: NetworkOptions = {}
): () => void {
  const clock = options.clock ?? { now: () => Date.now() };
  const trustProxy = options.trustProxy ?? false;
  const logger = options.logger ?? noopLogger;
  // Keep production limits untouched; only the explicit E2E escape hatch scales them.
  const roomRateLimitScale =
    options.roomRateLimitScale !== undefined && options.roomRateLimitScale > 0
      ? options.roomRateLimitScale
      : 1;
  const createCapacity = ROOM_CREATE_PER_MINUTE * roomRateLimitScale;
  const joinCapacity = ROOM_REQUESTS_PER_MINUTE * roomRateLimitScale;
  const ownedRoomLimit = Math.max(MAX_ROOMS_PER_IP, MAX_ROOMS_PER_IP * roomRateLimitScale);
  const sessions = new Map<string, Session>();
  const connectionsByIp = new Map<string, number>();
  const roomOwners = new Map<string, string>();
  const inputLimit = new IpRateLimiter(INPUT_BUCKET_CAPACITY, MAX_INPUTS_PER_SECOND);
  const joinLimit = new IpRateLimiter(joinCapacity, joinCapacity / 60);
  const createLimit = new IpRateLimiter(createCapacity, createCapacity / 60);
  const controlLimit = new IpRateLimiter(CONTROL_BUCKET_CAPACITY, CONTROL_REFILL_PER_SECOND);

  const emitter: RoomEmitter = {
    emit(event, payload, target) {
      if (!target) return;
      const destination = io.to(target);
      (
        destination.emit.bind(destination) as (
          event: ServerEventName,
          payload: ServerEventPayloads[ServerEventName]
        ) => void
      )(event, payload);
    }
  };
  const rooms = new RoomManager(emitter, clock);
  const scheduler = new FixedStepScheduler(() => {
    for (const room of rooms.rooms.values()) {
      if (!room.tick()) {
        room.dispose();
        rooms.remove(room);
        roomOwners.delete(room.roomId);
        logger.log("info", "room disposed", {
          roomId: room.roomId,
          runId: room.runId,
          event: "room:dispose"
        });
      }
    }
  }, options.schedulerClock);

  function sendError(
    socket: Socket,
    code:
      | RoomError["code"]
      | "INVALID_PAYLOAD"
      | "UNKNOWN_EVENT"
      | "VERSION_MISMATCH"
      | "PAYLOAD_TOO_LARGE",
    message: string,
    retryable = false
  ): void {
    socket.emit(
      "protocol:error",
      parseServerEvent("protocol:error", {
        protocolVersion: PROTOCOL_VERSION,
        code,
        message: message.slice(0, 256),
        retryable
      })
    );
  }

  function requireRoom(socket: Socket, roomId: string) {
    const session = sessions.get(socket.id);
    if (!session || session.roomId !== roomId) {
      throw new RoomError("NOT_ROOM_MEMBER", "Socket does not belong to this room");
    }
    return { session, room: rooms.get(roomId) };
  }

  function leaveRoom(socket: Socket): void {
    const session = sessions.get(socket.id);
    if (!session?.roomId) return;
    const room = rooms.rooms.get(session.roomId);
    socket.leave(session.roomId);
    session.roomId = null;
    if (!room) return;
    room.leave(session.playerId);
    if (room.members.size === 0) {
      rooms.remove(room);
      roomOwners.delete(room.roomId);
    }
  }

  function onConnection(socket: Socket): void {
    const ip = resolveClientIp(trustProxy, socket.handshake.headers, socket.handshake.address);
    const connections = connectionsByIp.get(ip) ?? 0;
    if (connections >= MAX_CONNECTIONS_PER_IP) {
      logger.log("warn", "connection rejected", {
        ip,
        reason: "connection-rate-limit",
        event: "connect"
      });
      sendError(socket, "RATE_LIMITED", "Too many connections", true);
      socket.disconnect(true);
      return;
    }
    connectionsByIp.set(ip, connections + 1);
    sessions.set(socket.id, {
      playerId: randomUUID(),
      roomId: null,
      schemaErrors: 0,
      schemaErrorWindowStartedAt: clock.now()
    });
    logger.log("info", "connection accepted", { ip, event: "connect" });
    socket.emit(
      "protocol:hello",
      parseServerEvent("protocol:hello", {
        protocolVersion: PROTOCOL_VERSION,
        socketId: socket.id,
        serverTime: clock.now(),
        transports: ["websocket"]
      })
    );

    socket.onAny((event: string, payload: unknown) => {
      try {
        const now = clock.now();
        if (!isClientEventName(event)) {
          sendError(socket, "UNKNOWN_EVENT", "Unknown event");
          return;
        }
        if (Buffer.byteLength(JSON.stringify(payload ?? null), "utf8") > MAX_SOCKET_PAYLOAD_BYTES) {
          sendError(socket, "PAYLOAD_TOO_LARGE", "Payload is too large");
          return;
        }
        if (
          (event === "room:create" || event === "room:join") &&
          Buffer.byteLength(JSON.stringify(payload ?? null), "utf8") >
            MAX_ROOM_REQUEST_PAYLOAD_BYTES
        ) {
          sendError(socket, "PAYLOAD_TOO_LARGE", "Room request is too large");
          return;
        }
        if (
          event === "player:input" &&
          Buffer.byteLength(JSON.stringify(payload ?? null), "utf8") > MAX_INPUT_PAYLOAD_BYTES
        ) {
          sendError(socket, "PAYLOAD_TOO_LARGE", "Input payload is too large");
          return;
        }

        let request: ParsedClientEvent;
        try {
          request = parseClientRequest(event, payload);
        } catch {
          const session = sessions.get(socket.id)!;
          if (now - session.schemaErrorWindowStartedAt > SCHEMA_ERROR_WINDOW_MS) {
            session.schemaErrors = 0;
            session.schemaErrorWindowStartedAt = now;
          }
          session.schemaErrors += 1;
          if (session.schemaErrors >= MAX_SCHEMA_ERRORS) {
            sendError(socket, "INVALID_PAYLOAD", "Too many invalid payloads");
            socket.disconnect(true);
            return;
          }
          sendError(socket, "INVALID_PAYLOAD", "Payload failed validation");
          return;
        }

        if (isControlEvent(request.event) && !controlLimit.check(ip, now).allowed) {
          throw new RoomError("RATE_LIMITED", "Control request rate limit exceeded", true);
        }

        if (request.event === "sync:ping") {
          socket.emit(
            "sync:pong",
            parseServerEvent("sync:pong", {
              protocolVersion: PROTOCOL_VERSION,
              clientTime: request.payload.clientTime,
              serverTime: now
            })
          );
          return;
        }

        if (request.event === "room:create" || request.event === "room:join") {
          const limit = request.event === "room:create" ? createLimit : joinLimit;
          if (!limit.check(ip, now).allowed) {
            throw new RoomError("RATE_LIMITED", "Room request rate limit exceeded", true);
          }
          if (request.event === "room:create") {
            const owned = [...roomOwners.values()].filter((owner) => owner === ip).length;
            if (owned >= ownedRoomLimit) {
              throw new RoomError("RATE_LIMITED", "Room limit exceeded", true);
            }
          }

          const reconnectToken =
            request.event === "room:join" ? request.payload.reconnectToken : undefined;
          const reconnecting = reconnectToken !== undefined;
          if (request.event === "room:create" || !reconnecting) leaveRoom(socket);
          const session = sessions.get(socket.id)!;
          const room =
            request.event === "room:create"
              ? rooms.create({
                  playerId: session.playerId,
                  displayName: request.payload.displayName,
                  preferredElement: request.payload.preferredElement,
                  ...(request.payload.preferredCharacter !== undefined
                    ? { preferredCharacter: request.payload.preferredCharacter }
                    : {}),
                  socketId: socket.id
                })
              : rooms.join({
                  roomCode: request.payload.roomCode,
                  displayName: request.payload.displayName,
                  preferredElement: request.payload.preferredElement,
                  ...(request.payload.preferredCharacter !== undefined
                    ? { preferredCharacter: request.payload.preferredCharacter }
                    : {}),
                  ...(reconnecting ? { reconnectToken: reconnectToken! } : {}),
                  ...(reconnecting ? {} : { playerId: session.playerId }),
                  socketId: socket.id
                });
          if (request.event === "room:create") roomOwners.set(room.roomId, ip);
          const member = reconnecting
            ? room.orderedMembers.find((candidate) => candidate.reconnectToken === reconnectToken)
            : room.members.get(session.playerId);
          if (!member)
            throw new RoomError("NOT_ROOM_MEMBER", "Membership could not be established");
          sessions.set(socket.id, {
            ...session,
            playerId: member.playerId,
            roomId: room.roomId
          });
          socket.join(room.roomId);
          if (!reconnecting) room.sendCredentials(socket.id, member.playerId);
          if (room.isActive && !reconnecting) room.sendFullState("join");
          room.broadcastState();
          const joinMessage = reconnecting
            ? "room reconnected"
            : request.event === "room:create"
              ? "room created"
              : "room joined";
          logger.log("info", joinMessage, {
            roomId: room.roomId,
            runId: room.runId,
            playerId: member.playerId,
            ip,
            event: request.event
          });
          return;
        }

        if (request.event === "room:leave") {
          const leaving = sessions.get(socket.id);
          logger.log("info", "room left", {
            roomId: leaving?.roomId ?? undefined,
            playerId: leaving?.playerId,
            ip,
            event: request.event
          });
          leaveRoom(socket);
          return;
        }

        if (request.event === "player:input") {
          if (!inputLimit.check(ip, now).allowed) {
            throw new RoomError("RATE_LIMITED", "Input rate limit exceeded", true);
          }
        }

        const { session, room } = requireRoom(socket, request.payload.roomId);
        switch (request.event) {
          case "room:select-character":
            room.selectCharacter(session.playerId, request.payload.character);
            break;
          case "room:select-element":
            room.selectElement(session.playerId, request.payload.element);
            break;
          case "room:ready":
            room.setReady(session.playerId, request.payload.ready);
            if (room.phase === "ready") room.startMatch();
            break;
          case "player:input":
            room.acceptInput(session.playerId, request.payload);
            break;
          case "pause:request":
            room.requestPause(session.playerId);
            break;
          case "match:restart-request":
            room.requestRestart(session.playerId, request.payload.confirm);
            break;
          case "sync:resync-request":
            room.sendFullState(request.payload.reason === "initial" ? "join" : "resync");
            break;
        }
      } catch (error) {
        const code = error instanceof RoomError ? error.code : "INVALID_PAYLOAD";
        const session = sessions.get(socket.id);
        logger.log("warn", "protocol error", {
          roomId: session?.roomId ?? undefined,
          playerId: session?.playerId,
          event: event,
          ip,
          reason: code
        });
        if (error instanceof RoomError) {
          sendError(socket, error.code, ERROR_MESSAGES[error.code], error.retryable);
        } else {
          sendError(socket, "INVALID_PAYLOAD", "Request could not be processed");
        }
      }
    });

    socket.on("disconnect", (reason: string) => {
      sessions.delete(socket.id);
      const remaining = (connectionsByIp.get(ip) ?? 1) - 1;
      if (remaining <= 0) connectionsByIp.delete(ip);
      else connectionsByIp.set(ip, remaining);
      for (const candidate of rooms.rooms.values()) {
        if (candidate.orderedMembers.some((member) => member.socketId === socket.id)) {
          const member = candidate.orderedMembers.find((m) => m.socketId === socket.id);
          logger.log("info", "disconnected", {
            roomId: candidate.roomId,
            runId: candidate.runId,
            playerId: member?.playerId,
            ip,
            event: "disconnect",
            reason
          });
          candidate.disconnect(socket.id);
          break;
        }
      }
    });
  }

  io.on("connection", onConnection);
  scheduler.start();
  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    scheduler.stop();
    io.off("connection", onConnection);
    for (const room of rooms.rooms.values()) room.dispose();
    roomOwners.clear();
    sessions.clear();
    connectionsByIp.clear();
  };
}
