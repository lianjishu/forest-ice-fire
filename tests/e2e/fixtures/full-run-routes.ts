/**
 * Keyboard-only waypoint routes for the three-level full run.
 *
 * ## How these numbers were produced
 *
 * They were **solved**, not hand-written. Every route was run end to end through the offline
 * replica of the browser control loop (`tests/route-sim.ts`: the real authoritative world, the
 * real client prediction, the real 30 Hz input sender, and a delayed transport) and adjusted
 * until the whole route passed on every transport in `TRANSPORT_ENVELOPE`. `tests/verify-routes.test.ts`
 * re-runs that verification as a strict assertion, so these numbers cannot silently rot.
 *
 * The route is *not* a list of independently chosen waypoints. Segment N's end position is
 * segment N+1's start, so every walk target moves the next takeoff, which moves its landing,
 * which moves the next walk. That coupling is why the routes are solved and verified as a
 * whole (see section 4.5 of `.claude/docs/session-handoff-2026-12-02-input-sequence-fix.md`).
 *
 * ## Why the direction key is released in the air
 *
 * `stepCharacter` sets the horizontal velocity from the input on every tick, with no inertia
 * and no friction, so the character stops dead the tick the server processes "no direction".
 * Releasing the direction key while the character is still airborne therefore *pins* the
 * landing at the release position. That is what makes the run reproducible: without it, the
 * character keeps running until the release arrives and lands wherever the network latency
 * happened to put it.
 *
 * ## The numbers
 *
 * Coordinates are authoritative top-left body positions (body 22x30 px); `top` is the platform
 * surface a landing must rest on (body y === top - 30). Every jump lands at least 30 px from
 * the nearer platform edge, and every gem is passed with at least 10 px of overlap.
 */

export interface LandingZone {
  /** Platform id from shared level data, for failure messages. */
  platform: string;
  /** Platform horizontal span [minX, maxX). */
  minX: number;
  maxX: number;
  /** Platform surface y. */
  top: number;
}

export interface WalkSegment {
  kind: "walk";
  /** Release the direction key once the predicted x reaches this value. */
  target: number;
  dir: 1 | -1;
  landing: LandingZone;
  /** The gem this walk collects, if any. */
  gemId?: string;
}

export interface JumpSegment {
  kind: "jump";
  /**
   * The x the character stands on before jumping.
   *
   * The takeoff is a *standing* one: the driver walks here, stops, and presses jump. The press
   * therefore takes effect at this exact x no matter how long it took to arrive, which is what
   * removed the run-off-the-ledge failures the running takeoff used to produce on the hops
   * whose trigger sat only ~16 px inside the source platform.
   */
  trigger: number;
  /**
   * Release the direction key once the predicted x reaches this value.
   *
   * This is a point above the target platform: releasing there pins the landing. It is aimed
   * a fixed inset inside the platform's left edge, capped by how far the hop's flight arc can
   * actually carry the body.
   */
  releaseX: number;
  dir: 1 | -1;
  landing: LandingZone;
  /** The gem this jump collects, if any. */
  gemId?: string;
}

export interface DropSegment {
  kind: "drop";
  /** Release the direction key once the predicted x reaches this value, then fall straight down. */
  stopX: number;
  dir: 1 | -1;
  landing: LandingZone;
}

export type RouteSegment = WalkSegment | JumpSegment | DropSegment;

export interface LevelRoute {
  levelId: string;
  fireGems: number;
  iceGems: number;
  fire: RouteSegment[];
  ice: RouteSegment[];
}

function zone(platform: string, minX: number, width: number, top: number): LandingZone {
  return { platform, top, minX, maxX: minX + width };
}

const FOREST_GROUND = zone("forest-ground", 0, 2560, 656);
const ICE_GROUND = zone("ice-ground", 0, 2880, 656);
const FIRE_GROUND = zone("fire-ground", 0, 3200, 656);

/** Platforms, shared by both elements of a level. */
const FOREST = {
  step1: zone("forest-step-1", 480, 192, 568),
  step2: zone("forest-step-2", 736, 160, 480),
  step3: zone("forest-step-3", 976, 200, 560),
  step4: zone("forest-step-4", 1264, 192, 512),
  step5: zone("forest-step-5", 1536, 160, 448),
  step6: zone("forest-step-6", 1792, 192, 512),
  step7: zone("forest-step-7", 2096, 160, 560)
} as const;

const ICE = {
  step1: zone("ice-step-1", 384, 160, 576),
  step2: zone("ice-step-2", 608, 160, 512),
  step3: zone("ice-step-3", 832, 160, 448),
  step4: zone("ice-step-4", 1056, 192, 384),
  step5: zone("ice-step-5", 1280, 160, 448),
  step6: zone("ice-step-6", 1536, 192, 512),
  step7: zone("ice-step-7", 1792, 168, 448),
  step8: zone("ice-step-8", 2032, 192, 384),
  step9: zone("ice-step-9", 2304, 160, 448),
  step10: zone("ice-step-10", 2528, 192, 512)
} as const;

const FIRE = {
  step1: zone("fire-step-1", 384, 160, 568),
  step2: zone("fire-step-2", 608, 160, 480),
  step3: zone("fire-step-3", 832, 192, 416),
  step4: zone("fire-step-4", 1088, 160, 480),
  step5: zone("fire-step-5", 1312, 192, 544),
  step6: zone("fire-step-6", 1568, 160, 480),
  step7: zone("fire-step-7", 1792, 192, 416),
  step8: zone("fire-step-8", 2048, 160, 480),
  step9: zone("fire-step-9", 2272, 192, 544),
  step10: zone("fire-step-10", 2528, 160, 480),
  step11: zone("fire-step-11", 2752, 192, 416)
} as const;

/** Shorthand constructors, so the route tables stay readable. */
function walk(target: number, landing: LandingZone, dir: 1 | -1 = 1, gemId?: string): WalkSegment {
  return gemId === undefined
    ? { kind: "walk", target, dir, landing }
    : { kind: "walk", target, dir, landing, gemId };
}

function jump(
  trigger: number,
  releaseX: number,
  landing: LandingZone,
  gemId?: string
): JumpSegment {
  return gemId === undefined
    ? { kind: "jump", trigger, releaseX, dir: 1, landing }
    : { kind: "jump", trigger, releaseX, dir: 1, landing, gemId };
}

function drop(stopX: number, landing: LandingZone): DropSegment {
  return { kind: "drop", stopX, dir: 1, landing };
}

/**
 * Forest: a teaching level with a low, wide staircase.
 *
 * Fire walks the staircase and drops past the lava; ice takes the same staircase and drops
 * past the water. Both finish on their own exit.
 */
const FOREST_FIRE: RouteSegment[] = [
  walk(333, FOREST_GROUND),
  jump(422, 560.7, FOREST.step1),
  walk(543, FOREST.step1, 1, "forest-fire-gem-1"),
  walk(597, FOREST.step1),
  jump(636, 775.38, FOREST.step2),
  walk(798, FOREST.step2),
  jump(860, 1050.73, FOREST.step3),
  walk(1100, FOREST.step3),
  jump(1140, 1294.05, FOREST.step4),
  walk(1371, FOREST.step4, 1, "forest-fire-gem-2"),
  walk(1381, FOREST.step4),
  jump(1420, 1566.72, FOREST.step5),
  walk(1575, FOREST.step5, -1, "forest-fire-gem-3"),
  walk(1620, FOREST.step5),
  jump(1660, 1847.07, FOREST.step6),
  walk(1909, FOREST.step6),
  jump(1948, 2131.4, FOREST.step7),
  walk(2200, FOREST.step7),
  drop(2312, FOREST_GROUND),
  walk(2381, FOREST_GROUND)
];

const FOREST_ICE: RouteSegment[] = [
  walk(333, FOREST_GROUND),
  jump(422, 560.7, FOREST.step1),
  walk(597, FOREST.step1),
  jump(636, 775.38, FOREST.step2),
  walk(779, FOREST.step2, -1, "forest-ice-gem-1"),
  walk(798, FOREST.step2),
  jump(860, 1050.73, FOREST.step3),
  walk(1100, FOREST.step3),
  jump(1140, 1294.05, FOREST.step4),
  walk(1381, FOREST.step4),
  jump(1420, 1566.72, FOREST.step5),
  walk(1620, FOREST.step5),
  jump(1660, 1847.07, FOREST.step6),
  walk(1851, FOREST.step6, -1, "forest-ice-gem-2"),
  walk(1909, FOREST.step6),
  jump(1948, 2131.4, FOREST.step7),
  walk(2155, FOREST.step7, 1, "forest-ice-gem-3"),
  walk(2200, FOREST.step7),
  drop(2312, FOREST_GROUND),
  walk(2461, FOREST_GROUND)
];

/** Ice cave: alternating one-way and solid platforms, with a mid-level drop. */
const ICE_FIRE: RouteSegment[] = [
  walk(241, ICE_GROUND),
  jump(310, 453.05, ICE.step1),
  walk(431, ICE.step1, -1, "ice-fire-gem-1"),
  walk(468, ICE.step1),
  jump(508, 654.72, ICE.step2),
  walk(692, ICE.step2),
  jump(732, 878.72, ICE.step3),
  walk(916, ICE.step3),
  jump(956, 1102.72, ICE.step4),
  walk(1115, ICE.step4, -1, "ice-fire-gem-2"),
  walk(1107, ICE.step4),
  jump(1162, 1349.07, ICE.step5),
  walk(1364, ICE.step5),
  jump(1404, 1591.07, ICE.step6),
  walk(1595, ICE.step6, -1, "ice-fire-gem-3"),
  walk(1653, ICE.step6),
  jump(1692, 1838.72, ICE.step7),
  walk(1883, ICE.step7),
  jump(1924, 2070.72, ICE.step8),
  walk(2132, ICE.step8),
  jump(2186, 2373.07, ICE.step9),
  walk(2355, ICE.step9, -1, "ice-fire-gem-4"),
  walk(2355, ICE.step9),
  jump(2426, 2613.07, ICE.step10),
  walk(2650, ICE.step10),
  drop(2760, ICE_GROUND),
  walk(2685, ICE_GROUND, -1)
];

const ICE_ICE: RouteSegment[] = [
  walk(241, ICE_GROUND),
  jump(310, 453.05, ICE.step1),
  walk(468, ICE.step1),
  jump(508, 654.72, ICE.step2),
  walk(655, ICE.step2, -1, "ice-ice-gem-1"),
  walk(692, ICE.step2),
  jump(732, 878.72, ICE.step3),
  walk(916, ICE.step3),
  jump(956, 1102.72, ICE.step4),
  walk(1107, ICE.step4),
  jump(1162, 1349.07, ICE.step5),
  walk(1335, ICE.step5, -1, "ice-ice-gem-2"),
  walk(1364, ICE.step5),
  jump(1404, 1591.07, ICE.step6),
  walk(1653, ICE.step6),
  jump(1692, 1838.72, ICE.step7),
  walk(1851, ICE.step7, -1, "ice-ice-gem-3"),
  walk(1883, ICE.step7),
  jump(1924, 2070.72, ICE.step8),
  walk(2132, ICE.step8),
  jump(2186, 2373.07, ICE.step9),
  walk(2355, ICE.step9),
  jump(2426, 2613.07, ICE.step10),
  walk(2587, ICE.step10, -1, "ice-ice-gem-4"),
  walk(2650, ICE.step10),
  drop(2760, ICE_GROUND),
  walk(2765, ICE_GROUND)
];

/** Fire: the longest level, zig-zagging between high and low platforms. */
const FIRE_FIRE: RouteSegment[] = [
  walk(238, FIRE_GROUND),
  jump(314, 453.38, FIRE.step1),
  walk(431, FIRE.step1, -1, "fire-fire-gem-1"),
  walk(468, FIRE.step1),
  jump(508, 647.38, FIRE.step2),
  walk(692, FIRE.step2),
  jump(732, 878.72, FIRE.step3),
  walk(891, FIRE.step3, -1, "fire-fire-gem-2"),
  walk(916, FIRE.step3),
  jump(970, 1157.07, FIRE.step4),
  walk(1139, FIRE.step4),
  jump(1210, 1397.07, FIRE.step5),
  walk(1379, FIRE.step5, -1, "fire-fire-gem-3"),
  walk(1429, FIRE.step5),
  jump(1468, 1614.72, FIRE.step6),
  walk(1652, FIRE.step6),
  jump(1692, 1838.72, FIRE.step7),
  walk(1859, FIRE.step7, 1, "fire-fire-gem-4"),
  walk(1876, FIRE.step7),
  jump(1930, 2117.07, FIRE.step8),
  walk(2099, FIRE.step8),
  jump(2170, 2357.07, FIRE.step9),
  walk(2389, FIRE.step9),
  jump(2428, 2574.72, FIRE.step10),
  walk(2612, FIRE.step10),
  jump(2652, 2798.72, FIRE.step11),
  walk(2811, FIRE.step11, -1, "fire-fire-gem-5"),
  walk(2875, FIRE.step11),
  drop(3032, FIRE_GROUND),
  walk(3021, FIRE_GROUND, -1)
];

const FIRE_ICE: RouteSegment[] = [
  walk(238, FIRE_GROUND),
  jump(314, 453.38, FIRE.step1),
  walk(468, FIRE.step1),
  jump(508, 647.38, FIRE.step2),
  walk(655, FIRE.step2, -1, "fire-ice-gem-1"),
  walk(692, FIRE.step2),
  jump(732, 878.72, FIRE.step3),
  walk(916, FIRE.step3),
  jump(970, 1157.07, FIRE.step4),
  walk(1131, FIRE.step4, -1, "fire-ice-gem-2"),
  walk(1139, FIRE.step4),
  jump(1210, 1397.07, FIRE.step5),
  walk(1429, FIRE.step5),
  jump(1468, 1614.72, FIRE.step6),
  walk(1619, FIRE.step6, -1, "fire-ice-gem-3"),
  walk(1652, FIRE.step6),
  jump(1692, 1838.72, FIRE.step7),
  walk(1876, FIRE.step7),
  jump(1930, 2117.07, FIRE.step8),
  walk(2099, FIRE.step8, -1, "fire-ice-gem-4"),
  walk(2099, FIRE.step8),
  jump(2170, 2357.07, FIRE.step9),
  walk(2389, FIRE.step9),
  jump(2428, 2574.72, FIRE.step10),
  walk(2579, FIRE.step10, -1, "fire-ice-gem-5"),
  walk(2612, FIRE.step10),
  jump(2652, 2798.72, FIRE.step11),
  walk(2875, FIRE.step11),
  drop(3032, FIRE_GROUND),
  walk(3101, FIRE_GROUND)
];

export const FULL_RUN_ROUTES: LevelRoute[] = [
  { levelId: "forest-01", fireGems: 3, iceGems: 3, fire: FOREST_FIRE, ice: FOREST_ICE },
  { levelId: "ice-cave-01", fireGems: 4, iceGems: 4, fire: ICE_FIRE, ice: ICE_ICE },
  { levelId: "fire-01", fireGems: 5, iceGems: 5, fire: FIRE_FIRE, ice: FIRE_ICE }
];
