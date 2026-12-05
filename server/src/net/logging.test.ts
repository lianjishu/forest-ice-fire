import { describe, expect, it } from "vitest";
import { compactFields, createLogger, noopLogger } from "./logging.js";

describe("network logging", () => {
  it("drops undefined fields but keeps correlation identifiers", () => {
    expect(
      compactFields({
        roomId: "room-1",
        playerId: undefined,
        runId: null,
        event: "room:join",
        ip: "203.0.113.7"
      })
    ).toEqual({ roomId: "room-1", runId: null, event: "room:join", ip: "203.0.113.7" });
  });

  it("redacts keys outside the allowlist even if a payload is spread in", () => {
    const spread = {
      roomId: "room-1",
      reconnectToken: "super-secret-token",
      payload: { nested: "secret" }
    } as unknown as Parameters<typeof compactFields>[0];

    expect(compactFields(spread)).toEqual({ roomId: "room-1" });
  });

  it("forwards to the matching sink level with a compact field object", () => {
    const calls: Array<{ level: string; message: string; fields: object }> = [];
    const logger = createLogger({
      info: (fields, message) => calls.push({ level: "info", message: message ?? "", fields }),
      warn: (fields, message) => calls.push({ level: "warn", message: message ?? "", fields }),
      error: (fields, message) => calls.push({ level: "error", message: message ?? "", fields })
    });

    logger.log("warn", "protocol error", { roomId: "room-1", eventSeq: 7, reason: "RATE_LIMITED" });
    logger.log("info", "connection accepted", { ip: "203.0.113.7", event: "connect" });

    expect(calls).toEqual([
      {
        level: "warn",
        message: "protocol error",
        fields: { roomId: "room-1", eventSeq: 7, reason: "RATE_LIMITED" }
      },
      {
        level: "info",
        message: "connection accepted",
        fields: { ip: "203.0.113.7", event: "connect" }
      }
    ]);
  });

  it("exposes a silent default logger", () => {
    expect(() =>
      noopLogger.log("error", "ignored", { roomId: "room-1", event: "test" })
    ).not.toThrow();
  });
});
