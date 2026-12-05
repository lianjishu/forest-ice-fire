import { afterEach, describe, expect, it } from "vitest";
import { PROTOCOL_VERSION } from "@forest-ice-fire/shared";
import { SecurityHarness, createRoom, emitUntyped, inputFor, nextEvent } from "./support.js";

let harness: SecurityHarness | undefined;

afterEach(async () => {
  await harness?.stop();
  harness = undefined;
});

interface AbuseCase {
  name: string;
  /** Build the hostile payload for a room that exists, or ignore the ids. */
  build: (roomId: string, playerId: string) => unknown;
}

function patched(patch: Record<string, unknown>): AbuseCase["build"] {
  return (roomId, playerId) => ({ ...inputFor(roomId, playerId, 1, 1), ...patch });
}

const ABUSE_CASES: AbuseCase[] = [
  { name: "axis as array", build: patched({ axis: [1] }) },
  { name: "axis as object", build: patched({ axis: { value: 1 } }) },
  { name: "axis as string", build: patched({ axis: "1" }) },
  { name: "axis as null", build: patched({ axis: null }) },
  { name: "axis as NaN", build: patched({ axis: Number.NaN }) },
  { name: "axis as Infinity", build: patched({ axis: Number.POSITIVE_INFINITY }) },
  { name: "axis 1.5 (fractional)", build: patched({ axis: 1.5 }) },
  { name: "axis 2 (out of range)", build: patched({ axis: 2 }) },
  { name: "axis -2 (out of range)", build: patched({ axis: -2 }) },
  { name: "inputSeq beyond SeqSchema max", build: patched({ inputSeq: 2_147_483_648 }) },
  {
    name: "inputSeq beyond Number.MAX_SAFE_INTEGER",
    build: patched({ inputSeq: Number.MAX_SAFE_INTEGER })
  },
  { name: "inputSeq negative", build: patched({ inputSeq: -1 }) },
  { name: "inputSeq as string", build: patched({ inputSeq: "1" }) },
  { name: "inputSeq as null", build: patched({ inputSeq: null }) },
  { name: "connectionEpoch negative", build: patched({ connectionEpoch: -1 }) },
  { name: "connectionEpoch beyond max", build: patched({ connectionEpoch: 2_147_483_648 }) },
  { name: "jumpHeld as string", build: patched({ jumpHeld: "false" }) },
  { name: "jumpHeld as number", build: patched({ jumpHeld: 0 }) },
  { name: "jumpHeld as null", build: patched({ jumpHeld: null }) },
  { name: "jumpPressId beyond max", build: patched({ jumpPressId: 2_147_483_648 }) },
  { name: "jumpPressId negative", build: patched({ jumpPressId: -1 }) },
  { name: "jumpPressId as array", build: patched({ jumpPressId: [0] }) },
  { name: "roomId as number", build: patched({ roomId: 42 }) },
  { name: "playerId as object", build: patched({ playerId: { id: "x" } }) },
  {
    name: "protocolVersion as string",
    build: patched({ protocolVersion: String(PROTOCOL_VERSION) })
  },
  { name: "protocolVersion as float", build: patched({ protocolVersion: PROTOCOL_VERSION + 0.5 }) },
  { name: "whole payload as empty array", build: () => [] },
  { name: "whole payload as string", build: () => "player:input" },
  { name: "whole payload as null", build: () => null },
  { name: "whole payload as number", build: () => 7 },
  { name: "whole payload as binary buffer", build: () => Buffer.from("attack", "utf8") }
];

describe("type abuse", () => {
  it("rejects wrong-typed, out-of-range, and non-finite input fields without crashing", async () => {
    harness = new SecurityHarness();
    await harness.start();
    const host = await createRoom(harness);
    const roomId = host.state.roomId;
    const playerId = host.state.players[0]!.playerId;

    for (const abuse of ABUSE_CASES) {
      // MAX_SCHEMA_ERRORS is 5 per socket, so every case gets a fresh connection.
      const attacker = await harness.connect();
      const error = nextEvent(attacker, "protocol:error");
      emitUntyped(attacker, "player:input", abuse.build(roomId, playerId));
      expect(await error, abuse.name).toMatchObject({ code: "INVALID_PAYLOAD" });
      attacker.disconnect();
    }

    expect(await harness.healthz()).toBe(200);
    // The original host socket is untouched and still receives traffic.
    const pong = nextEvent(host.socket, "sync:pong");
    host.socket.emit("sync:ping", { protocolVersion: PROTOCOL_VERSION, clientTime: 1 });
    expect(await pong).toMatchObject({ clientTime: 1 });
  }, 30_000);
});
