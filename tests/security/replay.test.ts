import { afterEach, describe, expect, it } from "vitest";
import { PROTOCOL_VERSION, type ProtocolError } from "@forest-ice-fire/shared";
import {
  SecurityHarness,
  createRoom,
  inputFor,
  nextEvent,
  startMatch,
  waitForSnapshot,
  type ClientSocket
} from "./support.js";

let harness: SecurityHarness | undefined;

afterEach(async () => {
  await harness?.stop();
  harness = undefined;
});

const settle = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("replayed input frames", () => {
  it("treats repeated identical frames as duplicates without errors or re-application", async () => {
    harness = new SecurityHarness();
    await harness.start();
    const host = await createRoom(harness);
    const roomId = host.state.roomId;
    const playerId = host.state.players[0]!.playerId;
    await startMatch(harness, host);

    const errors: ProtocolError[] = [];
    host.socket.on("protocol:error", (error) => errors.push(error));

    const first = inputFor(roomId, playerId, 1, 1);
    host.socket.emit("player:input", first);
    const applied = await waitForSnapshot(host.socket, (snapshot) =>
      snapshot.players.some((player) => player.playerId === playerId && player.ackInputSeq === 1)
    );
    expect(applied.players.find((player) => player.playerId === playerId)).toMatchObject({
      ackInputSeq: 1,
      facing: 1
    });

    // Replay the exact same frame 30 times. Duplicate sequences must be ignored, not re-applied.
    for (let attempt = 0; attempt < 30; attempt += 1) {
      host.socket.emit("player:input", { ...first });
    }
    await settle(80);

    expect(errors).toHaveLength(0);
    expect(host.socket.connected).toBe(true);
    const afterReplay = await waitForSnapshot(host.socket, (snapshot) =>
      snapshot.players.some((player) => player.playerId === playerId && player.ackInputSeq === 1)
    );
    expect(afterReplay.players.find((player) => player.playerId === playerId)).toMatchObject({
      ackInputSeq: 1,
      facing: 1
    });
    expect(await harness.healthz()).toBe(200);
  }, 25_000);

  it("does not re-apply an old frame after a newer ack", async () => {
    harness = new SecurityHarness();
    await harness.start();
    const host = await createRoom(harness);
    const roomId = host.state.roomId;
    const playerId = host.state.players[0]!.playerId;
    await startMatch(harness, host);

    const errors: ProtocolError[] = [];
    host.socket.on("protocol:error", (error) => errors.push(error));

    const oldFrame = inputFor(roomId, playerId, 1, 1);
    host.socket.emit("player:input", oldFrame);
    await waitForSnapshot(host.socket, (snapshot) =>
      snapshot.players.some((player) => player.playerId === playerId && player.ackInputSeq === 1)
    );

    // Advance to a newer frame that turns the character the other way.
    host.socket.emit("player:input", inputFor(roomId, playerId, 2, -1));
    const newer = await waitForSnapshot(host.socket, (snapshot) =>
      snapshot.players.some((player) => player.playerId === playerId && player.ackInputSeq === 2)
    );
    expect(newer.players.find((player) => player.playerId === playerId)).toMatchObject({
      ackInputSeq: 2,
      facing: -1
    });

    // Replay the stale frame many times: it must be dropped, so facing stays -1 and ack stays 2.
    for (let attempt = 0; attempt < 30; attempt += 1) {
      host.socket.emit("player:input", { ...oldFrame });
    }
    await settle(80);

    expect(errors).toHaveLength(0);
    const afterReplay = await waitForSnapshot(host.socket, (snapshot) =>
      snapshot.players.some((player) => player.playerId === playerId && player.ackInputSeq === 2)
    );
    const player = afterReplay.players.find((candidate) => candidate.playerId === playerId)!;
    expect(player.ackInputSeq).toBe(2);
    expect(player.facing).toBe(-1);

    // A genuine newer frame is still accepted after the replay noise.
    host.socket.emit("player:input", inputFor(roomId, playerId, 3, 1));
    const advanced = await waitForSnapshot(host.socket, (snapshot) =>
      snapshot.players.some(
        (candidate) => candidate.playerId === playerId && candidate.ackInputSeq === 3
      )
    );
    expect(advanced.players.find((candidate) => candidate.playerId === playerId)).toMatchObject({
      ackInputSeq: 3,
      facing: 1
    });
  }, 25_000);

  it("rejects a frame whose connection epoch predates the reconnect", async () => {
    harness = new SecurityHarness();
    await harness.start();
    const host = await createRoom(harness);
    const roomId = host.state.roomId;
    const playerId = host.state.players[0]!.playerId;
    expect(host.credentials.connectionEpoch).toBe(0);

    host.socket.disconnect();
    const reconnect = await harness.connect();
    const reconnectedPromise = nextEvent(reconnect, "room:reconnected");
    reconnect.emit("room:join", {
      protocolVersion: PROTOCOL_VERSION,
      roomCode: host.state.roomCode,
      displayName: "Host",
      preferredElement: "fire",
      reconnectToken: host.credentials.reconnectToken
    });
    const reconnected = await reconnectedPromise;
    expect(reconnected.connectionEpoch).toBe(1);

    const stale = nextProtocolError(reconnect);
    reconnect.emit("player:input", inputFor(roomId, playerId, 1, 1, 0));
    expect(await stale).toMatchObject({ code: "STALE_EPOCH" });

    // The bumped epoch passes the epoch gate; with no active world the next rejection is a
    // state error, which proves the epoch check itself accepted the frame.
    const current = nextProtocolError(reconnect);
    reconnect.emit("player:input", inputFor(roomId, playerId, 1, 1, 1));
    expect(await current).toMatchObject({ code: "INVALID_STATE" });
    expect(await harness.healthz()).toBe(200);
  }, 15_000);
});

function nextProtocolError(socket: ClientSocket): Promise<ProtocolError> {
  return nextEvent(socket, "protocol:error");
}
