import { afterEach, describe, expect, it } from "vitest";
import { PROTOCOL_VERSION } from "@forest-ice-fire/shared";
import {
  SecurityHarness,
  createRoom,
  emitUntyped,
  nextEvent,
  type ClientSocket
} from "./support.js";

let harness: SecurityHarness | undefined;

afterEach(async () => {
  await harness?.stop();
  harness = undefined;
});

function globalPolluted(): unknown {
  return ({} as Record<string, unknown>).polluted;
}

function expectCleanPrototype(): void {
  expect(globalPolluted()).toBeUndefined();
  expect((Object.prototype as unknown as Record<string, unknown>).polluted).toBeUndefined();
}

async function expectInvalidPayload(
  socket: ClientSocket,
  event: string,
  payload: unknown
): Promise<void> {
  const error = nextEvent(socket, "protocol:error");
  emitUntyped(socket, event, payload);
  expect(await error).toMatchObject({ code: "INVALID_PAYLOAD" });
}

describe("prototype pollution payloads", () => {
  it("rejects __proto__/constructor/prototype keys in player:input and leaves Object.prototype clean", async () => {
    harness = new SecurityHarness();
    await harness.start();
    const host = await createRoom(harness);
    const roomId = host.state.roomId;
    const playerId = host.state.players[0]!.playerId;

    // Build with JSON.parse so "__proto__" becomes an own enumerable property instead of
    // being swallowed by the object literal setter.
    const malicious = JSON.parse(
      `{"__proto__":{"polluted":"yes"},` +
        `"constructor":{"prototype":{"polluted":"yes"}},` +
        `"prototype":{"polluted":"yes"},` +
        `"protocolVersion":${PROTOCOL_VERSION},` +
        `"roomId":${JSON.stringify(roomId)},` +
        `"playerId":${JSON.stringify(playerId)},` +
        `"connectionEpoch":0,"inputSeq":1,"axis":1,"jumpHeld":false,"jumpPressId":0}`
    ) as Record<string, unknown>;

    expect(Object.hasOwn(malicious, "__proto__")).toBe(true);
    expect(Object.hasOwn(malicious, "constructor")).toBe(true);
    expect(Object.hasOwn(malicious, "prototype")).toBe(true);

    await expectInvalidPayload(host.socket, "player:input", malicious);
    expectCleanPrototype();

    // The same hostile object must not poison the room creation path either.
    const second = await harness.connect();
    const roomCreate = JSON.parse(
      `{"__proto__":{"polluted":"yes"},` +
        `"constructor":{"prototype":{"polluted":"yes"}},` +
        `"prototype":{"polluted":"yes"},` +
        `"protocolVersion":${PROTOCOL_VERSION},` +
        `"displayName":"Attacker","preferredElement":"fire"}`
    ) as Record<string, unknown>;
    await expectInvalidPayload(second, "room:create", roomCreate);
    expectCleanPrototype();

    // The process is still healthy and still accepts legitimate clients.
    expect(await harness.healthz()).toBe(200);
    const legit = await createRoom(harness, "Legit", "ice");
    expect(legit.state.players).toHaveLength(1);
  });
});
