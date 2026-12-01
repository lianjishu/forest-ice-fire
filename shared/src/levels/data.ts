import { LevelSchema, type Level } from "./schema.js";

export const FOREST_LEVEL: Level = LevelSchema.parse({
  id: "forest-01",
  theme: "forest",
  version: 1,
  worldWidth: 2560,
  worldHeight: 720,
  spawns: {
    fire: { x: 96, y: 626 },
    ice: { x: 144, y: 626 }
  },
  platforms: [
    { id: "forest-ground", x: 0, y: 656, width: 2560, height: 64, material: "ground" },
    { id: "forest-step-1", x: 480, y: 568, width: 192, height: 32, material: "wood" },
    { id: "forest-step-2", x: 736, y: 480, width: 160, height: 32, oneWay: true, material: "wood" },
    { id: "forest-step-3", x: 976, y: 560, width: 160, height: 32, material: "stone" },
    { id: "forest-step-4", x: 1264, y: 512, width: 192, height: 32, material: "stone" },
    {
      id: "forest-step-5",
      x: 1536,
      y: 448,
      width: 160,
      height: 32,
      oneWay: true,
      material: "wood"
    },
    { id: "forest-step-6", x: 1792, y: 512, width: 192, height: 32, material: "stone" },
    { id: "forest-step-7", x: 2112, y: 560, width: 160, height: 32, material: "wood" }
  ],
  hazards: [
    { id: "forest-water", kind: "water", x: 864, y: 640, width: 128, height: 16 },
    { id: "forest-lava", kind: "lava", x: 1664, y: 640, width: 160, height: 16 }
  ],
  gems: [
    { id: "forest-fire-gem-1", element: "fire", x: 548, y: 540 },
    { id: "forest-fire-gem-2", element: "fire", x: 1376, y: 484 },
    { id: "forest-fire-gem-3", element: "fire", x: 1580, y: 420 },
    { id: "forest-ice-gem-1", element: "ice", x: 784, y: 452 },
    { id: "forest-ice-gem-2", element: "ice", x: 1856, y: 484 },
    { id: "forest-ice-gem-3", element: "ice", x: 2160, y: 532 }
  ],
  checkpoints: [
    { id: "forest-fire-checkpoint", element: "fire", x: 1216, y: 608, width: 32, height: 48 },
    { id: "forest-ice-checkpoint", element: "ice", x: 1984, y: 608, width: 32, height: 48 }
  ],
  exits: [
    { id: "forest-fire-exit", element: "fire", x: 2368, y: 584, width: 48, height: 72 },
    { id: "forest-ice-exit", element: "ice", x: 2448, y: 584, width: 48, height: 72 }
  ],
  decorations: [
    { id: "forest-tree-1", kind: "tree", x: 256, y: 656, scale: 1.2 },
    { id: "forest-tree-2", kind: "tree", x: 1120, y: 656, scale: 0.9 },
    { id: "forest-rock-1", kind: "rock", x: 2048, y: 656, scale: 0.8 }
  ],
  teachingHints: [
    { id: "forest-hint-move", text: "A/D 或方向键移动，空格跳跃", x: 224, y: 520 },
    { id: "forest-hint-elements", text: "火免疫岩浆，冰免疫水潭", x: 928, y: 400 },
    { id: "forest-hint-exit", text: "收齐自己的宝石，两人一起抵达出口", x: 2208, y: 500 }
  ],
  suggestedPacing: "tutorial"
});

export const ICE_CAVE_LEVEL: Level = LevelSchema.parse({
  id: "ice-cave-01",
  theme: "ice-cave",
  version: 1,
  worldWidth: 2880,
  worldHeight: 720,
  spawns: {
    fire: { x: 96, y: 626 },
    ice: { x: 144, y: 626 }
  },
  platforms: [
    { id: "ice-ground", x: 0, y: 656, width: 2880, height: 64, material: "ice" },
    { id: "ice-step-1", x: 384, y: 576, width: 160, height: 32, material: "ice" },
    { id: "ice-step-2", x: 608, y: 512, width: 160, height: 32, oneWay: true, material: "ice" },
    { id: "ice-step-3", x: 832, y: 448, width: 160, height: 32, material: "stone" },
    { id: "ice-step-4", x: 1056, y: 384, width: 192, height: 32, material: "ice" },
    { id: "ice-step-5", x: 1280, y: 448, width: 160, height: 32, material: "stone" },
    { id: "ice-step-6", x: 1536, y: 512, width: 192, height: 32, oneWay: true, material: "ice" },
    { id: "ice-step-7", x: 1792, y: 448, width: 160, height: 32, material: "stone" },
    { id: "ice-step-8", x: 2048, y: 384, width: 192, height: 32, material: "ice" },
    { id: "ice-step-9", x: 2304, y: 448, width: 160, height: 32, oneWay: true, material: "ice" },
    { id: "ice-step-10", x: 2528, y: 512, width: 192, height: 32, material: "stone" }
  ],
  hazards: [
    { id: "ice-water-1", kind: "water", x: 704, y: 640, width: 160, height: 16 },
    { id: "ice-lava-1", kind: "lava", x: 1216, y: 640, width: 192, height: 16 },
    { id: "ice-water-2", kind: "water", x: 1888, y: 640, width: 192, height: 16 },
    { id: "ice-lava-2", kind: "lava", x: 2432, y: 640, width: 128, height: 16 }
  ],
  gems: [
    { id: "ice-fire-gem-1", element: "fire", x: 436, y: 548 },
    { id: "ice-fire-gem-2", element: "fire", x: 1120, y: 356 },
    { id: "ice-fire-gem-3", element: "fire", x: 1600, y: 484 },
    { id: "ice-fire-gem-4", element: "fire", x: 2360, y: 420 },
    { id: "ice-ice-gem-1", element: "ice", x: 660, y: 484 },
    { id: "ice-ice-gem-2", element: "ice", x: 1340, y: 420 },
    { id: "ice-ice-gem-3", element: "ice", x: 1856, y: 420 },
    { id: "ice-ice-gem-4", element: "ice", x: 2592, y: 484 }
  ],
  checkpoints: [
    { id: "ice-fire-checkpoint", element: "fire", x: 1472, y: 608, width: 32, height: 48 },
    { id: "ice-ice-checkpoint", element: "ice", x: 2240, y: 608, width: 32, height: 48 }
  ],
  exits: [
    { id: "ice-fire-exit", element: "fire", x: 2672, y: 584, width: 48, height: 72 },
    { id: "ice-ice-exit", element: "ice", x: 2752, y: 584, width: 48, height: 72 }
  ],
  decorations: [
    { id: "ice-crystal-1", kind: "crystal", x: 320, y: 656, scale: 1.1 },
    { id: "ice-crystal-2", kind: "crystal", x: 1728, y: 656, scale: 1.4 },
    { id: "ice-ruin-1", kind: "ruin", x: 2512, y: 656, scale: 1 }
  ],
  teachingHints: [
    { id: "ice-hint-routes", text: "高低路线各有宝石，等待同伴后再前进", x: 480, y: 340 },
    { id: "ice-hint-checkpoint", text: "触碰同元素检查点保存复活位置", x: 1408, y: 560 }
  ],
  suggestedPacing: "cooperative"
});

export const FIRE_LEVEL: Level = LevelSchema.parse({
  id: "fire-01",
  theme: "fire",
  version: 1,
  worldWidth: 3200,
  worldHeight: 720,
  spawns: {
    fire: { x: 96, y: 626 },
    ice: { x: 144, y: 626 }
  },
  platforms: [
    { id: "fire-ground", x: 0, y: 656, width: 3200, height: 64, material: "stone" },
    { id: "fire-step-1", x: 384, y: 568, width: 160, height: 32, material: "metal" },
    { id: "fire-step-2", x: 608, y: 480, width: 160, height: 32, oneWay: true, material: "metal" },
    { id: "fire-step-3", x: 832, y: 416, width: 192, height: 32, material: "stone" },
    { id: "fire-step-4", x: 1088, y: 480, width: 160, height: 32, material: "metal" },
    { id: "fire-step-5", x: 1312, y: 544, width: 192, height: 32, oneWay: true, material: "stone" },
    { id: "fire-step-6", x: 1568, y: 480, width: 160, height: 32, material: "metal" },
    { id: "fire-step-7", x: 1792, y: 416, width: 192, height: 32, material: "stone" },
    { id: "fire-step-8", x: 2048, y: 480, width: 160, height: 32, oneWay: true, material: "metal" },
    { id: "fire-step-9", x: 2272, y: 544, width: 192, height: 32, material: "stone" },
    { id: "fire-step-10", x: 2528, y: 480, width: 160, height: 32, material: "metal" },
    { id: "fire-step-11", x: 2752, y: 416, width: 192, height: 32, oneWay: true, material: "stone" }
  ],
  hazards: [
    { id: "fire-lava-1", kind: "lava", x: 704, y: 640, width: 192, height: 16 },
    { id: "fire-water-1", kind: "water", x: 1152, y: 640, width: 160, height: 16 },
    { id: "fire-lava-2", kind: "lava", x: 1728, y: 640, width: 224, height: 16 },
    { id: "fire-water-2", kind: "water", x: 2336, y: 640, width: 192, height: 16 },
    { id: "fire-lava-3", kind: "lava", x: 2848, y: 640, width: 160, height: 16 }
  ],
  gems: [
    { id: "fire-fire-gem-1", element: "fire", x: 436, y: 540 },
    { id: "fire-fire-gem-2", element: "fire", x: 896, y: 388 },
    { id: "fire-fire-gem-3", element: "fire", x: 1384, y: 516 },
    { id: "fire-fire-gem-4", element: "fire", x: 1864, y: 388 },
    { id: "fire-fire-gem-5", element: "fire", x: 2816, y: 388 },
    { id: "fire-ice-gem-1", element: "ice", x: 660, y: 452 },
    { id: "fire-ice-gem-2", element: "ice", x: 1136, y: 452 },
    { id: "fire-ice-gem-3", element: "ice", x: 1624, y: 452 },
    { id: "fire-ice-gem-4", element: "ice", x: 2104, y: 452 },
    { id: "fire-ice-gem-5", element: "ice", x: 2584, y: 452 }
  ],
  checkpoints: [
    { id: "fire-fire-checkpoint", element: "fire", x: 1472, y: 608, width: 32, height: 48 },
    { id: "fire-ice-checkpoint", element: "ice", x: 2464, y: 608, width: 32, height: 48 }
  ],
  exits: [
    { id: "fire-fire-exit", element: "fire", x: 3008, y: 584, width: 48, height: 72 },
    { id: "fire-ice-exit", element: "ice", x: 3088, y: 584, width: 48, height: 72 }
  ],
  decorations: [
    { id: "fire-torch-1", kind: "torch", x: 320, y: 656, scale: 1 },
    { id: "fire-ruin-1", kind: "ruin", x: 1504, y: 656, scale: 1.3 },
    { id: "fire-torch-2", kind: "torch", x: 2704, y: 656, scale: 1.2 }
  ],
  teachingHints: [
    { id: "fire-hint-final", text: "最后一段：收齐宝石，保持协作，一起抵达终点", x: 2720, y: 340 }
  ],
  suggestedPacing: "climactic"
});
