import { afterEach, describe, expect, it } from "vitest";
import { PROTOCOL_VERSION, type ProtocolError } from "@forest-ice-fire/shared";
import { SecurityHarness, createRoom, emitUntyped, nextEvent } from "./support.js";

let harness: SecurityHarness | undefined;

afterEach(async () => {
  await harness?.stop();
  harness = undefined;
});

const ITERATIONS = 300;
/** MAX_SCHEMA_ERRORS is 5 per socket; stay below it so each burst stays connected. */
const FRAMES_PER_SOCKET = 4;

/** Deterministic pseudo-random generator so a failure is reproducible. */
function makeRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1_664_525 + 1_013_904_223) >>> 0;
    return state / 0x1_0000_0000;
  };
}

const EVENTS = [
  "player:input",
  "room:create",
  "room:join",
  "room:leave",
  "room:select-character",
  "room:select-element",
  "room:ready",
  "pause:request",
  "match:restart-request",
  "sync:ping",
  "sync:resync-request",
  "player:teleport",
  "admin:shutdown",
  "__proto__",
  "constructor",
  "toString"
] as const;

const PRIMITIVES: readonly unknown[] = [
  null,
  undefined,
  true,
  false,
  0,
  -1,
  1.5,
  Number.NaN,
  Number.POSITIVE_INFINITY,
  Number.MAX_SAFE_INTEGER,
  "",
  "x",
  "1",
  "\u0000",
  "__proto__",
  [],
  {},
  [1, 2, 3],
  { nested: { deep: [null] } }
];

function randomValue(random: () => number, depth = 0): unknown {
  const roll = random();
  if (depth >= 3 || roll < 0.55) {
    return PRIMITIVES[Math.floor(random() * PRIMITIVES.length)];
  }
  if (roll < 0.8) {
    return Array.from({ length: Math.floor(random() * 4) }, () => randomValue(random, depth + 1));
  }
  const result: Record<string, unknown> = {};
  for (let index = 0; index < Math.floor(random() * 4); index += 1) {
    result[`k${index}`] = randomValue(random, depth + 1);
  }
  return result;
}

const settle = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("malformed payload fuzz loop", () => {
  it("disconnects a client that exceeds the schema-error budget while keeping the process healthy", async () => {
    harness = new SecurityHarness();
    await harness.start();
    const attacker = await harness.connect();

    // Five invalid payloads in one window hit MAX_SCHEMA_ERRORS, which is by design. The
    // server answers each invalid frame with INVALID_PAYLOAD and then closes the socket.
    const disconnected = new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Timed out waiting for disconnect")), 5_000);
      attacker.on("disconnect", (reason: string) => {
        clearTimeout(timer);
        resolve(reason);
      });
    });
    for (let attempt = 0; attempt < 5; attempt += 1) {
      emitUntyped(attacker, "player:input", { protocolVersion: "wrong", seq: attempt });
    }
    expect(await disconnected).toEqual(expect.any(String));

    // The process survives the abusive client and still accepts a new, well-behaved one.
    expect(await harness.healthz()).toBe(200);
    const fresh = await createRoom(harness, "Fresh", "ice");
    expect(fresh.state.players).toHaveLength(1);
    const pong = nextEvent(fresh.socket, "sync:pong");
    fresh.socket.emit("sync:ping", { protocolVersion: PROTOCOL_VERSION, clientTime: 5 });
    expect(await pong).toMatchObject({ clientTime: 5 });
    expect(await harness.healthz()).toBe(200);
  }, 20_000);

  it("never crashes the process across 300 random malformed events", async () => {
    harness = new SecurityHarness();
    await harness.start();
    const host = await createRoom(harness);
    const roomId = host.state.roomId;
    const playerId = host.state.players[0]!.playerId;

    const protocolErrors: ProtocolError[] = [];
    const uncaught: unknown[] = [];
    const onUncaught = (error: unknown) => uncaught.push(error);
    process.on("uncaughtException", onUncaught);
    process.on("unhandledRejection", onUncaught);

    try {
      const random = makeRandom(0xc0ff_ee);
      let attacker = await harness.connect();
      attacker.on("protocol:error", (error) => protocolErrors.push(error));
      let framesOnSocket = 0;

      for (let iteration = 0; iteration < ITERATIONS; iteration += 1) {
        const event = EVENTS[Math.floor(random() * EVENTS.length)]!;
        const payload =
          random() < 0.5
            ? randomValue(random)
            : {
                protocolVersion: PROTOCOL_VERSION,
                roomId,
                playerId,
                connectionEpoch: 0,
                inputSeq: Math.floor(random() * 4),
                axis: Math.floor(random() * 5) - 2,
                jumpHeld: random() < 0.5,
                jumpPressId: Math.floor(random() * 4)
              };
        emitUntyped(attacker, event, payload);
        framesOnSocket += 1;

        // Rotate to a fresh connection before the schema-error budget disconnects this one.
        if (framesOnSocket >= FRAMES_PER_SOCKET) {
          attacker.disconnect();
          await settle(5);
          attacker = await harness.connect();
          attacker.on("protocol:error", (error) => protocolErrors.push(error));
          framesOnSocket = 0;
        }

        if (iteration % 50 === 0) {
          expect(await harness.healthz()).toBe(200);
        }
      }

      // Drain queued packets, then prove the process is alive regardless of client disconnects.
      await settle(150);
      expect(uncaught).toEqual([]);
      expect(await harness.healthz()).toBe(200);

      // A brand-new connection still completes the protocol handshake and round-trips a ping.
      const survivor = await harness.connect();
      const pong = nextEvent(survivor, "sync:pong");
      survivor.emit("sync:ping", { protocolVersion: PROTOCOL_VERSION, clientTime: 42 });
      expect(await pong).toMatchObject({ clientTime: 42 });

      // Everything the server answered was a well-formed protocol error.
      for (const error of protocolErrors) {
        expect(error.protocolVersion).toBe(PROTOCOL_VERSION);
        expect(typeof error.message).toBe("string");
      }
    } finally {
      process.off("uncaughtException", onUncaught);
      process.off("unhandledRejection", onUncaught);
    }
  }, 60_000);
});
