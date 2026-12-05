import { afterEach, describe, expect, it } from "vitest";
import { PROTOCOL_VERSION } from "@forest-ice-fire/shared";
import {
  SecurityHarness,
  createRoom,
  deeplyNestedPacket,
  emitUntyped,
  inputFor,
  nextBoundaryOutcome,
  nextEvent,
  sendEnginePacket
} from "./support.js";

let harness: SecurityHarness | undefined;

afterEach(async () => {
  await harness?.stop();
  harness = undefined;
});

describe("oversized and deeply nested payloads", () => {
  it("rejects a payload above maxHttpBufferSize by closing the connection, keeping /healthz up", async () => {
    harness = new SecurityHarness();
    await harness.start();
    const host = await createRoom(harness);

    // maxHttpBufferSize is 16 KiB in createGameServer; exceed it at the transport layer.
    const outcome = nextBoundaryOutcome(host.socket);
    const huge = {
      ...inputFor(host.state.roomId, host.state.players[0]!.playerId, 1, 1),
      padding: "x".repeat(17 * 1024)
    };
    emitUntyped(host.socket, "player:input", huge);

    const result = await outcome;
    // Engine.IO/ws may drop the oversized frame and close, or the handler's byte-length guard
    // may answer PAYLOAD_TOO_LARGE first; both are acceptable rejection paths.
    if (result.kind === "error") {
      expect(result.error.code).toBe("PAYLOAD_TOO_LARGE");
    } else {
      expect(result.reason.length).toBeGreaterThan(0);
    }

    expect(await harness.healthz()).toBe(200);
    // A fresh client can still connect and transact after the oversized frame.
    const fresh = await createRoom(harness, "AfterHuge", "ice");
    expect(fresh.state.players).toHaveLength(1);
    expect(await harness.healthz()).toBe(200);
  }, 15_000);

  it("survives a 5000-deep nested array frame without a stack overflow and stays healthy", async () => {
    harness = new SecurityHarness();
    await harness.start();
    const host = await createRoom(harness);

    const outcome = nextBoundaryOutcome(host.socket);
    sendEnginePacket(host.socket, deeplyNestedPacket("player:input", 5_000));

    const result = await outcome;
    if (result.kind === "error") {
      expect(result.error.code).toBe("INVALID_PAYLOAD");
    } else {
      // Parser recursion (JSON.parse) may reject the frame and drop the socket; a crash of the
      // process would instead surface as a failed health check below.
      expect(result.reason.length).toBeGreaterThan(0);
    }

    expect(await harness.healthz()).toBe(200);
    const fresh = await createRoom(harness, "AfterNested", "fire");
    expect(fresh.state.players).toHaveLength(1);
    expect(await harness.healthz()).toBe(200);
  }, 15_000);

  it("rejects an oversized room:create without wedging the server", async () => {
    harness = new SecurityHarness();
    await harness.start();
    const attacker = await harness.connect();

    const outcome = nextBoundaryOutcome(attacker);
    emitUntyped(attacker, "room:create", {
      protocolVersion: PROTOCOL_VERSION,
      displayName: "A".repeat(40 * 1024),
      preferredElement: "fire"
    });
    const result = await outcome;
    if (result.kind === "error") {
      expect(result.error.code).toBe("PAYLOAD_TOO_LARGE");
    } else {
      expect(result.reason.length).toBeGreaterThan(0);
    }

    expect(await harness.healthz()).toBe(200);
    const legit = await createRoom(harness, "Legit", "ice");
    expect(legit.state.players).toHaveLength(1);
  }, 15_000);

  it("still answers normal traffic after a payload just under the limit", async () => {
    harness = new SecurityHarness();
    await harness.start();
    const host = await createRoom(harness);

    // The serialized frame must stay below MAX_INPUT_PAYLOAD_BYTES (2048) to reach the schema
    // (unrecognized-key) path instead of the size guard; 1_700 padding bytes keeps it ~1.9 KiB.
    const error = nextEvent(host.socket, "protocol:error");
    emitUntyped(host.socket, "player:input", {
      ...inputFor(host.state.roomId, host.state.players[0]!.playerId, 1, 1),
      padding: "x".repeat(1_700)
    });
    expect(await error).toMatchObject({ code: "INVALID_PAYLOAD" });

    const pong = nextEvent(host.socket, "sync:pong");
    host.socket.emit("sync:ping", { protocolVersion: PROTOCOL_VERSION, clientTime: 9 });
    expect(await pong).toMatchObject({ clientTime: 9 });
    expect(await harness.healthz()).toBe(200);
  });
});
