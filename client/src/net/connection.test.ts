import { describe, expect, it, vi } from "vitest";
import { PROTOCOL_VERSION } from "@forest-ice-fire/shared";
import { createAppStore } from "../app/store";
import { createTypedConnection, type TypedSocket } from "./connection";

interface FakeSocket extends TypedSocket {
  fire(event: string, payload?: unknown): void;
}

function fakeSocket(): FakeSocket {
  const handlers = new Map<string, (...args: never[]) => void>();
  const socket = {
    connected: false,
    on(event: string, handler: (...args: never[]) => void) {
      handlers.set(event, handler);
      return this;
    },
    onAny(handler: (event: string, payload: unknown) => void) {
      handlers.set("any", handler as (...args: never[]) => void);
      return this;
    },
    emit: vi.fn(),
    disconnect: vi.fn(),
    connect: vi.fn(),
    fire(event: string, payload?: unknown) {
      if (event === "connect") this.connected = true;
      handlers.get(event)?.(payload as never);
      if (event !== "connect" && event !== "disconnect") {
        handlers.get("any")?.(event as never, payload as never);
      }
    }
  };
  return socket as unknown as FakeSocket;
}

describe("typed connection", () => {
  it("uses websocket and validates every inbound event", () => {
    const store = createAppStore();
    const socket = fakeSocket();
    const onServerEvent = vi.fn();
    const io = vi.fn(() => socket);
    createTypedConnection(store, {
      serverUrl: "http://localhost",
      io,
      onServerEvent,
      onConnected: vi.fn(),
      onDisconnect: vi.fn()
    });
    expect(io).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ transports: ["websocket"] })
    );
    socket.fire("protocol:hello", {
      protocolVersion: PROTOCOL_VERSION,
      socketId: "s",
      serverTime: 1,
      transports: ["websocket"]
    });
    expect(onServerEvent).toHaveBeenCalledWith(
      "protocol:hello",
      expect.objectContaining({ socketId: "s" })
    );
    socket.fire("room:state", { invalid: true });
    expect(store.getState().connection).toBe("fatal");
    expect(socket.disconnect).toHaveBeenCalled();
  });

  it("notifies the app after every live connection and stops after close", () => {
    const store = createAppStore();
    const socket = fakeSocket();
    const onConnected = vi.fn();
    const connection = createTypedConnection(store, {
      serverUrl: "http://localhost",
      io: () => socket,
      onServerEvent: vi.fn(),
      onConnected,
      onDisconnect: vi.fn()
    });
    socket.fire("connect");
    expect(store.getState().connection).toBe("connected");
    expect(onConnected).toHaveBeenCalledTimes(1);
    connection.close();
    socket.fire("connect");
    expect(onConnected).toHaveBeenCalledTimes(1);
  });

  it("stops automatic reconnect on version mismatch", () => {
    const store = createAppStore();
    const socket = fakeSocket();
    createTypedConnection(store, {
      serverUrl: "http://localhost",
      io: () => socket,
      onServerEvent: vi.fn(),
      onConnected: vi.fn(),
      onDisconnect: vi.fn()
    });
    socket.fire("protocol:hello", {
      protocolVersion: PROTOCOL_VERSION + 1,
      socketId: "s",
      serverTime: 1,
      transports: ["websocket"]
    });
    expect(store.getState()).toMatchObject({ connection: "fatal", fatal: true });
    expect(socket.disconnect).toHaveBeenCalled();
  });
});
