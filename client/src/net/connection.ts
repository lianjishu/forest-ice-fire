import type { Socket } from "socket.io-client";
import {
  PROTOCOL_VERSION,
  parseServerEvent,
  type ClientEventName,
  type ClientEventPayloads,
  type ClientToServerEvents,
  type ServerEventName,
  type ServerEventPayloads,
  type ServerToClientEvents
} from "@forest-ice-fire/shared";
import type { AppStore } from "../app/store";

export type TypedSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export interface TypedConnection {
  socket: TypedSocket;
  emit<K extends ClientEventName>(event: K, payload: ClientEventPayloads[K]): void;
  close(): void;
}

export interface ConnectionDependencies {
  serverUrl: string;
  io: (url: string, options: { transports: ["websocket"]; reconnection: boolean }) => TypedSocket;
  onServerEvent: <K extends ServerEventName>(event: K, payload: ServerEventPayloads[K]) => void;
  onConnected: () => void;
  onDisconnect: (reason: string) => void;
}

export function createTypedConnection(
  store: AppStore,
  deps: ConnectionDependencies
): TypedConnection {
  const socket = deps.io(deps.serverUrl, { transports: ["websocket"], reconnection: true });
  let closed = false;
  socket.on("connect", () => {
    if (closed) return;
    store.setState({ connection: "connected" });
    deps.onConnected();
  });
  socket.on("disconnect", (reason: string) => {
    if (closed) return;
    store.setState({
      connection: reason === "io server disconnect" ? "disconnected" : "reconnecting"
    });
    deps.onDisconnect(reason);
  });
  socket.on("connect_error", () => {
    if (!closed) store.setState({ connection: "reconnecting" });
  });
  socket.onAny((event: string, payload: unknown) => {
    if (closed) return;
    if (
      event === "protocol:hello" &&
      typeof payload === "object" &&
      payload !== null &&
      "protocolVersion" in payload &&
      payload.protocolVersion !== PROTOCOL_VERSION
    ) {
      closed = true;
      store.setState({
        connection: "fatal",
        fatal: true,
        error: {
          protocolVersion: PROTOCOL_VERSION,
          code: "VERSION_MISMATCH",
          message: "客户端与服务端协议版本不一致，请更新后重试。",
          retryable: false
        }
      });
      socket.disconnect();
      return;
    }
    try {
      const parsed = parseServerEvent(event as ServerEventName, payload);
      deps.onServerEvent(event as ServerEventName, parsed as ServerEventPayloads[ServerEventName]);
    } catch {
      closed = true;
      store.setState({
        connection: "fatal",
        fatal: true,
        error: {
          protocolVersion: PROTOCOL_VERSION,
          code: "INVALID_PAYLOAD",
          message: "收到无效协议消息，已停止自动重连。",
          retryable: false
        }
      });
      socket.disconnect();
    }
  });
  return {
    socket,
    emit(event, payload) {
      if (!closed) {
        (
          socket.emit as (
            event: ClientEventName,
            payload: ClientEventPayloads[ClientEventName]
          ) => void
        )(event, payload);
      }
    },
    close() {
      closed = true;
      socket.disconnect();
    }
  };
}
