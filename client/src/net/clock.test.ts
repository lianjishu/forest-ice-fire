import { describe, expect, it } from "vitest";
import { INPUT_GAP_TIMEOUT_MS, PROTOCOL_VERSION, TICK_MS } from "@forest-ice-fire/shared";
import { Clock } from "./clock";

describe("clock", () => {
  it("estimates server offset with half RTT", () => {
    const clock = new Clock();
    clock.sample(1000, { protocolVersion: PROTOCOL_VERSION, clientTime: 1000, serverTime: 5000 });
    expect(clock.toServerTime(1000)).toBe(5000);
    expect(clock.toServerTime(1100)).toBe(5100);
    expect(clock.rttMs).toBe(0);
  });

  it("anchors absolute client time to the match-relative server tick", () => {
    const clock = new Clock();
    clock.anchor(120, 1_000_000);
    expect(clock.toServerTime(1_000_000)).toBeCloseTo(120 * TICK_MS);
    expect(clock.toServerTime(1_000_100)).toBeCloseTo(120 * TICK_MS + 100);
  });

  it("keeps the match-relative origin when RTT samples refine the absolute offset", () => {
    const clock = new Clock();
    clock.sample(1000, { protocolVersion: PROTOCOL_VERSION, clientTime: 1000, serverTime: 5000 });
    clock.anchor(120, 2000);
    clock.sample(3000, { protocolVersion: PROTOCOL_VERSION, clientTime: 3000, serverTime: 7002 });
    expect(clock.toServerTime(3000)).toBeCloseTo(120 * TICK_MS + 1002);
  });

  it("freezes match time while paused and resumes from the authoritative tick", () => {
    const clock = new Clock();
    clock.anchor(120, 1_000_000);
    clock.pause(120);
    expect(clock.toServerTime(1_006_000)).toBeCloseTo(120 * TICK_MS);
    clock.anchor(120, 1_006_000);
    expect(clock.toServerTime(1_006_100)).toBeCloseTo(120 * TICK_MS + 100);
  });

  it("rejects negative or excessive RTT samples", () => {
    const clock = new Clock();
    clock.sample(1000, { protocolVersion: PROTOCOL_VERSION, clientTime: 1000, serverTime: 5000 });
    clock.sample(900, { protocolVersion: PROTOCOL_VERSION, clientTime: 1000, serverTime: 5000 });
    expect(clock.toServerTime(1000)).toBe(5000);
    clock.sample(1000 + INPUT_GAP_TIMEOUT_MS * 3, {
      protocolVersion: PROTOCOL_VERSION,
      clientTime: 1000,
      serverTime: 5000
    });
    expect(clock.toServerTime(1000)).toBe(5000);
    expect(TICK_MS).toBeCloseTo(16.6667, 3);
  });
});
