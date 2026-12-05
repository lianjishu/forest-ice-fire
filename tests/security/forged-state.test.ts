import { afterEach, describe, expect, it } from "vitest";
import { PROTOCOL_VERSION } from "@forest-ice-fire/shared";
import {
  SecurityHarness,
  createRoom,
  emitUntyped,
  inputFor,
  joinRoom,
  nextEvent,
  startMatch,
  waitForSnapshot
} from "./support.js";

let harness: SecurityHarness | undefined;

afterEach(async () => {
  await harness?.stop();
  harness = undefined;
});

describe("forged authoritative state", () => {
  it("rejects inputs that smuggle position, deaths, or completion into the frame", async () => {
    harness = new SecurityHarness();
    await harness.start();
    const host = await createRoom(harness);
    const roomId = host.state.roomId;
    const playerId = host.state.players[0]!.playerId;
    await startMatch(harness, host);

    const forgedFields: Array<Record<string, unknown>> = [
      { position: { x: 999_999, y: 0 } },
      { x: 999_999, y: 0 },
      { deaths: 0 },
      { completed: true },
      { alive: false },
      { collectedGemIds: ["all"] },
      { exitHoldTicks: [60, 60] },
      { serverTick: 0 },
      { facing: -1 }
    ];

    for (const fields of forgedFields) {
      const attacker = await harness.connect();
      const error = nextEvent(attacker, "protocol:error");
      emitUntyped(attacker, "player:input", {
        ...inputFor(roomId, playerId, 1, 0),
        ...fields
      });
      expect(await error).toMatchObject({ code: "INVALID_PAYLOAD" });
      attacker.disconnect();
    }

    // The authoritative snapshot never moved: no forged field was applied.
    const snapshot = await waitForSnapshot(host.socket, (state) =>
      state.players.some((player) => player.playerId === playerId)
    );
    const player = snapshot.players.find((candidate) => candidate.playerId === playerId)!;
    expect(player.ackInputSeq).toBe(0);
    expect(player.deaths).toBe(0);
    expect(player.alive).toBe(true);
    expect(await harness.healthz()).toBe(200);
  }, 20_000);

  it("rejects inputs attributed to the opponent or another room", async () => {
    harness = new SecurityHarness();
    await harness.start();
    const host = await createRoom(harness);
    const roomId = host.state.roomId;
    const guest = await joinRoom(harness, host.state.roomCode);
    const started = nextEvent(host.socket, "match:started");
    for (const client of [host.socket, guest.socket]) {
      client.emit("room:ready", { protocolVersion: PROTOCOL_VERSION, roomId, ready: true });
    }
    await started;
    await waitForSnapshot(host.socket, (snapshot) => snapshot.phase === "playing");
    const hostPlayerId = host.state.players[0]!.playerId;
    const opponent = guest.state.players.find((player) => player.playerId !== hostPlayerId)!;

    // Claiming the opponent's identity fails the epoch/identity gate.
    const identityError = nextEvent(host.socket, "protocol:error");
    host.socket.emit("player:input", inputFor(roomId, opponent.playerId, 1, 1));
    expect(await identityError).toMatchObject({ code: "STALE_EPOCH" });

    // A fabricated room id is refused before it can drive a world.
    const roomError = nextEvent(host.socket, "protocol:error");
    host.socket.emit(
      "player:input",
      inputFor("11111111-1111-4111-8111-111111111111", hostPlayerId, 1, 1)
    );
    expect(await roomError).toMatchObject({ code: "NOT_ROOM_MEMBER" });

    const pong = nextEvent(host.socket, "sync:pong");
    host.socket.emit("sync:ping", { protocolVersion: PROTOCOL_VERSION, clientTime: 3 });
    expect(await pong).toMatchObject({ clientTime: 3 });
  }, 20_000);
});
