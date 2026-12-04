import { describe, expect, it } from "vitest";
import { LEVELS, toFixedPoint, type GameSnapshot } from "@forest-ice-fire/shared";
import { snapshotToRenderPlayers, toRenderPixel } from "./render-state";

describe("render state", () => {
  it("converts fixed point only at the render boundary", () => {
    expect(toRenderPixel(toFixedPoint(12.5))).toBe(12.5);
  });

  it("preserves authority and marks only the local player", () => {
    const snapshot = {
      players: [
        { playerId: "p1", x: 10, y: 20, alive: true, invulnerableTicks: 1 },
        { playerId: "p2", x: 30, y: 40, alive: false, invulnerableTicks: 0 }
      ]
    } as GameSnapshot;
    const result = snapshotToRenderPlayers(
      snapshot,
      "p1",
      new Map([
        ["p1", "fire"],
        ["p2", "ice"]
      ])
    );
    expect(result[0]).toMatchObject({ x: 10, local: true, element: "fire" });
    expect(result[1]).toMatchObject({ x: 30, local: false, alive: false, element: "ice" });
    expect(LEVELS[0]?.id).toBe("forest-01");
  });
});
