import type { Level } from "@forest-ice-fire/shared";

/**
 * Small, valid levels used by the weak-network tests.
 *
 * They are deliberately hand-authored (not the shipped LEVELS) so that the invariants are
 * reachable and cheap to reason about:
 *
 *  - `makeStressLevel` puts both lethal hazard kinds and a set of solid walls / ledges right next
 *    to the spawns, so a random walk actually collides with geometry and dies from hazards.
 *  - `makeCompletionLevel` is a flat runway with the two exits at the far right and both gems on
 *    the way, so an exit-seeking policy clears it deterministically.
 *  - `makeGemGatedLevel` is the same runway with the fire gem placed *behind* the fire spawn, so
 *    the fire player can stand on its exit without ever collecting it.
 *
 * All of them are validated by the Room constructor when injected through RoomManager, so a
 * broken fixture fails loudly instead of silently weakening a test.
 */

export function makeStressLevel(): Level {
  return {
    id: "stress-01",
    theme: "forest",
    version: 1,
    worldWidth: 1000,
    worldHeight: 400,
    spawns: { fire: { x: 60, y: 340 }, ice: { x: 100, y: 340 } },
    platforms: [
      {
        id: "stress-ground",
        x: 0,
        y: 370,
        width: 1000,
        height: 30,
        oneWay: false,
        material: "ground"
      },
      // Boundary walls keep a random walk inside the level, so any "fall" death would be a
      // genuine defect rather than the walker leaving the world.
      {
        id: "stress-left-wall",
        x: 0,
        y: 200,
        width: 30,
        height: 170,
        oneWay: false,
        material: "stone"
      },
      {
        id: "stress-right-wall",
        x: 970,
        y: 200,
        width: 30,
        height: 170,
        oneWay: false,
        material: "stone"
      },
      {
        id: "stress-wall",
        x: 280,
        y: 250,
        width: 30,
        height: 120,
        oneWay: false,
        material: "stone"
      },
      {
        id: "stress-ledge",
        x: 380,
        y: 300,
        width: 160,
        height: 20,
        oneWay: false,
        material: "wood"
      },
      {
        id: "stress-oneway",
        x: 600,
        y: 290,
        width: 140,
        height: 20,
        oneWay: true,
        material: "wood"
      }
    ],
    hazards: [
      { id: "stress-water", kind: "water", x: 150, y: 356, width: 100, height: 14 },
      { id: "stress-lava", kind: "lava", x: 700, y: 356, width: 100, height: 14 }
    ],
    gems: [
      { id: "stress-fire-gem", element: "fire", x: 90, y: 330 },
      { id: "stress-ice-gem", element: "ice", x: 120, y: 330 }
    ],
    checkpoints: [],
    exits: [
      { id: "stress-fire-exit", element: "fire", x: 840, y: 300, width: 48, height: 70 },
      { id: "stress-ice-exit", element: "ice", x: 900, y: 300, width: 48, height: 70 }
    ],
    decorations: [],
    teachingHints: [],
    suggestedPacing: "tutorial"
  };
}

export function makeCompletionLevel(): Level {
  return {
    id: "complete-01",
    theme: "forest",
    version: 1,
    worldWidth: 800,
    worldHeight: 400,
    spawns: { fire: { x: 60, y: 340 }, ice: { x: 110, y: 340 } },
    platforms: [
      {
        id: "complete-ground",
        x: 0,
        y: 370,
        width: 800,
        height: 30,
        oneWay: false,
        material: "ground"
      }
    ],
    hazards: [],
    gems: [
      { id: "complete-fire-gem", element: "fire", x: 200, y: 330 },
      { id: "complete-ice-gem", element: "ice", x: 260, y: 330 }
    ],
    checkpoints: [],
    exits: [
      { id: "complete-fire-exit", element: "fire", x: 500, y: 300, width: 60, height: 70 },
      { id: "complete-ice-exit", element: "ice", x: 620, y: 300, width: 60, height: 70 }
    ],
    decorations: [],
    teachingHints: [],
    suggestedPacing: "tutorial"
  };
}

export function makeGemGatedLevel(): Level {
  const level = makeCompletionLevel();
  return {
    ...level,
    id: "gem-gated-01",
    gems: [
      // Behind the fire spawn: the fire player walks right and never collects it.
      { id: "gem-gated-fire-gem", element: "fire", x: 10, y: 330 },
      { id: "gem-gated-ice-gem", element: "ice", x: 260, y: 330 }
    ]
  };
}
