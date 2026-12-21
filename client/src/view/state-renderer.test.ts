import { describe, expect, it } from "vitest";
import { LEVELS, toFixedPoint, type Character, type GameSnapshot } from "@forest-ice-fire/shared";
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
    const characters = new Map<string, Character>([
      ["p1", "fire-female"],
      ["p2", "ice-adventurer"]
    ]);
    const result = snapshotToRenderPlayers(snapshot, "p1", characters);
    expect(result[0]).toMatchObject({
      x: 10,
      local: true,
      element: "fire",
      character: "fire-female",
      invulnerable: true
    });
    expect(result[1]).toMatchObject({
      x: 30,
      local: false,
      alive: false,
      element: "ice",
      character: "ice-adventurer"
    });
    expect(LEVELS[0]?.id).toBe("forest-01");
  });

  it("maps every character to its own element", () => {
    const snapshot = {
      players: [
        { playerId: "p1", x: 0, y: 0, alive: true, invulnerableTicks: 0 },
        { playerId: "p2", x: 0, y: 0, alive: true, invulnerableTicks: 0 }
      ]
    } as GameSnapshot;
    const characters = new Map<string, Character>([
      ["p1", "fire-3d"],
      ["p2", "ice-kenney"]
    ]);
    const result = snapshotToRenderPlayers(snapshot, null, characters);
    expect(result.map((player) => player.character)).toEqual(["fire-3d", "ice-kenney"]);
    expect(result.map((player) => player.element)).toEqual(["fire", "ice"]);
    expect(result.every((player) => !player.local)).toBe(true);
  });

  it("falls back to the classic fire character when the room has no entry", () => {
    const snapshot = {
      players: [
        { playerId: "p1", x: 0, y: 0, alive: true, invulnerableTicks: 0 },
        { playerId: "p2", x: 0, y: 0, alive: true, invulnerableTicks: 0 }
      ]
    } as GameSnapshot;
    const result = snapshotToRenderPlayers(snapshot, "p1", new Map());
    expect(result[0]).toMatchObject({ character: "fire-kenney", element: "fire" });
  });
});
