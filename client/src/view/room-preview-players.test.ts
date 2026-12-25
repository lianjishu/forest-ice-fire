import { describe, expect, it } from "vitest";
import { getLevel } from "@forest-ice-fire/shared";
import { createTestRoom } from "../app/test-fixtures";
import { createRoomPreviewPlayers } from "./room-preview-players";

const forest = getLevel("forest-01").level;

describe("createRoomPreviewPlayers", () => {
  it("returns no players without a room", () => {
    expect(createRoomPreviewPlayers(null, "p1")).toEqual([]);
  });

  it("uses forest spawns, selected characters, and zero velocity", () => {
    const state = createTestRoom({
      players: [
        {
          playerId: "p1",
          displayName: "Host",
          element: "fire",
          character: "fire-3d",
          ready: false,
          connectionState: "connected",
          connectionEpoch: 1
        },
        {
          playerId: "p2",
          displayName: "Guest",
          element: "ice",
          character: "ice-3d",
          ready: false,
          connectionState: "connected",
          connectionEpoch: 1
        }
      ]
    });
    expect(createRoomPreviewPlayers(state, "p2")).toEqual([
      {
        playerId: "p1",
        x: forest.spawns.fire.x,
        y: forest.spawns.fire.y,
        vx: 0,
        vy: 0,
        grounded: true,
        character: "fire-3d",
        element: "fire",
        facing: 1,
        alive: true,
        invulnerable: false,
        local: false
      },
      {
        playerId: "p2",
        x: forest.spawns.ice.x,
        y: forest.spawns.ice.y,
        vx: 0,
        vy: 0,
        grounded: true,
        character: "ice-3d",
        element: "ice",
        facing: 1,
        alive: true,
        invulnerable: false,
        local: true
      }
    ]);
  });
});
