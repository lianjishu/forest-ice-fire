import { io, type Socket } from "socket.io-client";
import { createGameServer, type GameServer } from "@forest-ice-fire/server";
import {
  PROTOCOL_VERSION,
  type ClientToServerEvents,
  type GameSnapshot,
  type ProtocolError,
  type ServerEventName,
  type ServerEventPayloads,
  type ServerToClientEvents
} from "@forest-ice-fire/shared";

export type ClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

/** Controllable clock injected into the server's network layer (rate limits, schema windows). */
export class RoomClock {
  time = 1_000;

  now(): number {
    return this.time;
  }

  advance(ms: number): void {
    this.time += ms;
  }
}

export class SecurityHarness {
  readonly clock = new RoomClock();
  readonly clients: ClientSocket[] = [];
  server: GameServer | undefined;
  address = "";

  async start(): Promise<void> {
    this.server = createGameServer(
      {
        host: "127.0.0.1",
        port: 0,
        corsOrigins: [],
        logLevel: "silent",
        trustProxy: false
      },
      { clock: this.clock }
    );
    this.address = await this.server.app.listen({ host: "127.0.0.1", port: 0 });
  }

  async connect(): Promise<ClientSocket> {
    if (!this.server) throw new Error("Server has not been started");
    const socket: ClientSocket = io(this.address, {
      transports: ["websocket"],
      reconnection: false
    });
    this.clients.push(socket);
    await nextEvent(socket, "protocol:hello");
    return socket;
  }

  async healthz(): Promise<number> {
    const response = await fetch(`${this.address}/healthz`);
    return response.status;
  }

  async stop(): Promise<void> {
    this.server?.cleanup();
    for (const client of this.clients.splice(0)) client.disconnect();
    await this.server?.io.close();
    await this.server?.app.close();
    this.server = undefined;
  }
}

/** socket.io's generic `on`/`off` overloads cannot narrow on a generic event name. */
type UntypedListener = (payload: never) => void;
type UntypedSubscribe = (event: string, listener: UntypedListener) => unknown;

export function nextEvent<K extends ServerEventName>(
  socket: ClientSocket,
  event: K,
  timeoutMs = 5_000
): Promise<ServerEventPayloads[K]> {
  return new Promise((resolve, reject) => {
    const on = socket.on.bind(socket) as unknown as UntypedSubscribe;
    const off = socket.off.bind(socket) as unknown as UntypedSubscribe;
    const timer = setTimeout(() => {
      off(event, listener);
      reject(new Error(`Timed out waiting for ${event}`));
    }, timeoutMs);
    const listener = ((payload: ServerEventPayloads[K]) => {
      clearTimeout(timer);
      off(event, listener);
      resolve(payload);
    }) as unknown as UntypedListener;
    on(event, listener);
  });
}

export function waitForSnapshot(
  socket: ClientSocket,
  predicate: (snapshot: GameSnapshot) => boolean,
  timeoutMs = 5_000
): Promise<GameSnapshot> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off("game:snapshot", listener);
      reject(new Error("Timed out waiting for matching snapshot"));
    }, timeoutMs);
    const listener = (snapshot: GameSnapshot) => {
      if (!predicate(snapshot)) return;
      clearTimeout(timer);
      socket.off("game:snapshot", listener);
      resolve(snapshot);
    };
    socket.on("game:snapshot", listener);
  });
}

export async function createRoom(
  harness: SecurityHarness,
  displayName = "Host",
  preferredElement: "fire" | "ice" = "fire"
) {
  const socket = await harness.connect();
  const statePromise = nextEvent(socket, "room:state");
  const credentialsPromise = nextEvent(socket, "room:credentials");
  socket.emit("room:create", { protocolVersion: PROTOCOL_VERSION, displayName, preferredElement });
  const [state, credentials] = await Promise.all([statePromise, credentialsPromise]);
  return { socket, state, credentials };
}

export async function joinRoom(
  harness: SecurityHarness,
  roomCode: string,
  displayName = "Guest",
  preferredElement: "fire" | "ice" = "ice",
  reconnectToken?: string
) {
  const socket = await harness.connect();
  const statePromise = nextEvent(socket, "room:state");
  const credentialsPromise = reconnectToken ? undefined : nextEvent(socket, "room:credentials");
  socket.emit("room:join", {
    protocolVersion: PROTOCOL_VERSION,
    roomCode,
    displayName,
    preferredElement,
    ...(reconnectToken ? { reconnectToken } : {})
  });
  const [state, credentials] = await Promise.all([statePromise, credentialsPromise]);
  return { socket, state, credentials };
}

export async function startMatch(
  harness: SecurityHarness,
  host: Awaited<ReturnType<typeof createRoom>>
): Promise<ClientSocket> {
  const guest = await joinRoom(harness, host.state.roomCode);
  const started = nextEvent(host.socket, "match:started");
  host.socket.emit("room:ready", {
    protocolVersion: PROTOCOL_VERSION,
    roomId: host.state.roomId,
    ready: true
  });
  guest.socket.emit("room:ready", {
    protocolVersion: PROTOCOL_VERSION,
    roomId: host.state.roomId,
    ready: true
  });
  await started;
  await waitForSnapshot(host.socket, (snapshot) => snapshot.phase === "playing");
  return guest.socket;
}

export function inputFor(
  roomId: string,
  playerId: string,
  inputSeq: number,
  axis: number,
  connectionEpoch = 0
) {
  return {
    protocolVersion: PROTOCOL_VERSION,
    roomId,
    playerId,
    connectionEpoch,
    inputSeq,
    axis,
    jumpHeld: false,
    jumpPressId: 0
  };
}

/** Emit an arbitrary, possibly schema-invalid payload through the typed client. */
export function emitUntyped(socket: ClientSocket, event: string, payload: unknown): void {
  (socket as unknown as { emit(eventName: string, data: unknown): void }).emit(event, payload);
}

/** Send a raw Socket.IO packet string over the underlying Engine.IO transport. */
export function sendEnginePacket(socket: ClientSocket, packet: string): void {
  socket.io.engine.send(packet);
}

export type BoundaryOutcome =
  { kind: "error"; error: ProtocolError } | { kind: "disconnect"; reason: string };

/** Resolve with whichever arrives first: a protocol error or a transport disconnect. */
export function nextBoundaryOutcome(
  socket: ClientSocket,
  timeoutMs = 5_000
): Promise<BoundaryOutcome> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("Timed out waiting for a protocol error or disconnect"));
    }, timeoutMs);
    const onError = (error: ProtocolError) => {
      cleanup();
      resolve({ kind: "error", error });
    };
    const onDisconnect = (reason: string) => {
      cleanup();
      resolve({ kind: "disconnect", reason });
    };
    function cleanup(): void {
      clearTimeout(timer);
      socket.off("protocol:error", onError);
      socket.off("disconnect", onDisconnect);
    }
    socket.on("protocol:error", onError);
    socket.on("disconnect", onDisconnect);
  });
}

/** Build a raw Socket.IO EVENT packet whose payload is a deeply nested array. */
export function deeplyNestedPacket(event: string, depth: number): string {
  return `2[${JSON.stringify(event)},${"[".repeat(depth)}${"]".repeat(depth)}]`;
}
