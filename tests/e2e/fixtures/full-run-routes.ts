/**
 * Keyboard-only waypoint routes for the three-level full run.
 *
 * Every jump takeoff window below was verified offline against the real authoritative
 * `stepCharacter` + `StaticColliderGrid` simulation (60 Hz, 1/256 px fixed point), including
 * side-block, one-way platform, coyote-time and landing-overhang behaviour. The e2e driver
 * triggers jumps from position conditions (never blind durations), so frame-rate drift only
 * shifts the takeoff by a few pixels, which these windows absorb.
 *
 * Coordinates are authoritative top-left body positions (body 22x30 px); `top` is the
 * platform surface a landing must rest on (body y === top - 30).
 */

export interface LandingZone {
  /** Platform id from shared level data, for failure messages. */
  platform: string;
  /** Platform surface y. */
  top: number;
  /** Platform horizontal span [minX, maxX). */
  minX: number;
  maxX: number;
}

export interface WalkSegment {
  kind: "walk";
  target: number;
  dir: 1 | -1;
  /**
   * Final stance before the level exit.
   *
   * The exit interaction rect is only 40 px wide, so the resting place has to land on it
   * exactly. Releasing the direction key stops the client prediction at once while the server
   * keeps applying the held direction until the release arrives, so the character slides past
   * the release point by the network round-trip distance. The driver therefore closes the loop
   * on the authoritative position for this segment only; waypoints stay on the open-loop
   * prediction so the verified jump takeoff windows are not disturbed.
   */
  final?: boolean;
}

export interface JumpSegment {
  kind: "jump";
  /**
   * Nominal takeoff x. The driver presses jump a few pixels before this value (see
   * JUMP_PRESS_LEAD_PX in full-run-driver.ts) so the authoritative takeoff lands inside the
   * verified window below despite press->takeoff latency.
   */
  trigger: number;
  /** Verified feasible server takeoff window (inclusive), for diagnostics. */
  takeoffMin: number;
  takeoffMax: number;
  dir: 1 | -1;
  landing: LandingZone;
}

export interface DropSegment {
  kind: "drop";
  /** Release the direction key once predicted x reaches this value, then fall straight down. */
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

export const FULL_RUN_ROUTES: LevelRoute[] = [
  {
    levelId: "forest-01",
    fireGems: 3,
    iceGems: 3,
    fire: [
      {
        kind: "jump",
        trigger: 406,
        takeoffMin: 380,
        takeoffMax: 440,
        dir: 1,
        landing: zone("forest-step-1", 480, 192, 568)
      },
      { kind: "walk", target: 600, dir: 1 },
      {
        kind: "jump",
        trigger: 644,
        takeoffMin: 620,
        takeoffMax: 674,
        dir: 1,
        landing: zone("forest-step-2", 736, 160, 480)
      },
      { kind: "walk", target: 840, dir: 1 },
      {
        kind: "jump",
        trigger: 852,
        takeoffMin: 816,
        takeoffMax: 896,
        dir: 1,
        landing: zone("forest-step-3", 976, 200, 560)
      },
      { kind: "walk", target: 1117, dir: 1 },
      // Rise 48 px, gap 88 px (forest-step-3 widened to 200 px so this critical gap stays
      // within 70% of the measured 132 px jump reach). Verified window [1125, 1176].
      {
        kind: "jump",
        trigger: 1132,
        takeoffMin: 1125,
        takeoffMax: 1176,
        dir: 1,
        landing: zone("forest-step-4", 1264, 192, 512)
      },
      { kind: "walk", target: 1390, dir: 1 },
      {
        kind: "jump",
        trigger: 1431,
        takeoffMin: 1401,
        takeoffMax: 1456,
        dir: 1,
        landing: zone("forest-step-5", 1536, 160, 448)
      },
      { kind: "walk", target: 1600, dir: 1 },
      // Fire is lava-immune: drop straight into the lava pool and walk out.
      { kind: "drop", stopX: 1750, dir: 1, landing: FOREST_GROUND },
      // Stand on the fire exit (interaction rect 2372..2412, centre 2392).
      { kind: "walk", target: 2380, dir: 1, final: true }
    ],
    ice: [
      {
        kind: "jump",
        trigger: 406,
        takeoffMin: 380,
        takeoffMax: 440,
        dir: 1,
        landing: zone("forest-step-1", 480, 192, 568)
      },
      { kind: "walk", target: 632, dir: 1 },
      {
        kind: "jump",
        trigger: 644,
        takeoffMin: 624,
        takeoffMax: 674,
        dir: 1,
        landing: zone("forest-step-2", 736, 160, 480)
      },
      { kind: "walk", target: 800, dir: 1 },
      {
        kind: "jump",
        trigger: 852,
        takeoffMin: 816,
        takeoffMax: 896,
        dir: 1,
        landing: zone("forest-step-3", 976, 200, 560)
      },
      { kind: "walk", target: 1117, dir: 1 },
      {
        kind: "jump",
        trigger: 1132,
        takeoffMin: 1125,
        takeoffMax: 1176,
        dir: 1,
        landing: zone("forest-step-4", 1264, 192, 512)
      },
      { kind: "walk", target: 1419, dir: 1 },
      {
        kind: "jump",
        trigger: 1431,
        takeoffMin: 1405,
        takeoffMax: 1456,
        dir: 1,
        landing: zone("forest-step-5", 1536, 160, 448)
      },
      { kind: "walk", target: 1644, dir: 1 },
      {
        kind: "jump",
        trigger: 1656,
        takeoffMin: 1620,
        takeoffMax: 1696,
        dir: 1,
        landing: zone("forest-step-6", 1792, 192, 512)
      },
      { kind: "walk", target: 1870, dir: 1 },
      {
        kind: "jump",
        trigger: 1964,
        takeoffMin: 1940,
        takeoffMax: 1984,
        dir: 1,
        landing: zone("forest-step-7", 2112, 160, 560)
      },
      { kind: "walk", target: 2180, dir: 1 },
      { kind: "drop", stopX: 2320, dir: 1, landing: FOREST_GROUND },
      { kind: "walk", target: 2460, dir: 1, final: true }
    ]
  },
  {
    levelId: "ice-cave-01",
    fireGems: 4,
    iceGems: 4,
    fire: [
      {
        kind: "jump",
        trigger: 321,
        takeoffMin: 300,
        takeoffMax: 349,
        dir: 1,
        landing: zone("ice-step-1", 384, 160, 576)
      },
      { kind: "walk", target: 460, dir: 1 },
      {
        kind: "jump",
        trigger: 508,
        takeoffMin: 476,
        takeoffMax: 544,
        dir: 1,
        landing: zone("ice-step-2", 608, 160, 512)
      },
      { kind: "walk", target: 680, dir: 1 },
      {
        kind: "jump",
        trigger: 736,
        takeoffMin: 700,
        takeoffMax: 768,
        dir: 1,
        landing: zone("ice-step-3", 832, 160, 448)
      },
      { kind: "walk", target: 900, dir: 1 },
      {
        kind: "jump",
        trigger: 958,
        takeoffMin: 924,
        takeoffMax: 992,
        dir: 1,
        landing: zone("ice-step-4", 1056, 192, 384)
      },
      { kind: "walk", target: 1140, dir: 1 },
      { kind: "drop", stopX: 1310, dir: 1, landing: zone("ice-step-5", 1280, 160, 448) },
      { kind: "walk", target: 1384, dir: 1 },
      {
        kind: "jump",
        trigger: 1396,
        takeoffMin: 1364,
        takeoffMax: 1440,
        dir: 1,
        landing: zone("ice-step-6", 1536, 192, 512)
      },
      { kind: "walk", target: 1620, dir: 1 },
      {
        kind: "jump",
        trigger: 1696,
        takeoffMin: 1660,
        takeoffMax: 1728,
        dir: 1,
        landing: zone("ice-step-7", 1792, 168, 448)
      },
      { kind: "walk", target: 1922, dir: 1 },
      {
        kind: "jump",
        trigger: 1934,
        takeoffMin: 1918,
        takeoffMax: 1960,
        dir: 1,
        landing: zone("ice-step-8", 2048, 192, 384)
      },
      { kind: "walk", target: 2184, dir: 1 },
      {
        kind: "jump",
        trigger: 2196,
        takeoffMin: 2160,
        takeoffMax: 2240,
        dir: 1,
        landing: zone("ice-step-9", 2304, 160, 448)
      },
      { kind: "walk", target: 2380, dir: 1 },
      {
        kind: "jump",
        trigger: 2426,
        takeoffMin: 2390,
        takeoffMax: 2464,
        dir: 1,
        landing: zone("ice-step-10", 2528, 192, 512)
      },
      { kind: "walk", target: 2650, dir: 1 },
      { kind: "drop", stopX: 2735, dir: 1, landing: ICE_GROUND },
      { kind: "walk", target: 2690, dir: -1, final: true }
    ],
    ice: [
      {
        kind: "jump",
        trigger: 321,
        takeoffMin: 300,
        takeoffMax: 349,
        dir: 1,
        landing: zone("ice-step-1", 384, 160, 576)
      },
      { kind: "walk", target: 496, dir: 1 },
      {
        kind: "jump",
        trigger: 508,
        takeoffMin: 480,
        takeoffMax: 544,
        dir: 1,
        landing: zone("ice-step-2", 608, 160, 512)
      },
      { kind: "walk", target: 680, dir: 1 },
      {
        kind: "jump",
        trigger: 736,
        takeoffMin: 700,
        takeoffMax: 768,
        dir: 1,
        landing: zone("ice-step-3", 832, 160, 448)
      },
      { kind: "walk", target: 946, dir: 1 },
      {
        kind: "jump",
        trigger: 958,
        takeoffMin: 927,
        takeoffMax: 992,
        dir: 1,
        landing: zone("ice-step-4", 1056, 192, 384)
      },
      { kind: "walk", target: 1140, dir: 1 },
      { kind: "drop", stopX: 1310, dir: 1, landing: zone("ice-step-5", 1280, 160, 448) },
      { kind: "walk", target: 1360, dir: 1 },
      {
        kind: "jump",
        trigger: 1396,
        takeoffMin: 1364,
        takeoffMax: 1440,
        dir: 1,
        landing: zone("ice-step-6", 1536, 192, 512)
      },
      { kind: "walk", target: 1684, dir: 1 },
      {
        kind: "jump",
        trigger: 1696,
        takeoffMin: 1661,
        takeoffMax: 1728,
        dir: 1,
        landing: zone("ice-step-7", 1792, 168, 448)
      },
      { kind: "walk", target: 1870, dir: 1 },
      {
        kind: "jump",
        trigger: 1934,
        takeoffMin: 1914,
        takeoffMax: 1960,
        dir: 1,
        landing: zone("ice-step-8", 2048, 192, 384)
      },
      { kind: "walk", target: 2184, dir: 1 },
      {
        kind: "jump",
        trigger: 2196,
        takeoffMin: 2160,
        takeoffMax: 2240,
        dir: 1,
        landing: zone("ice-step-9", 2304, 160, 448)
      },
      { kind: "walk", target: 2414, dir: 1 },
      {
        kind: "jump",
        trigger: 2426,
        takeoffMin: 2390,
        takeoffMax: 2464,
        dir: 1,
        landing: zone("ice-step-10", 2528, 192, 512)
      },
      { kind: "walk", target: 2610, dir: 1 },
      // Ice is water-immune but must clear the lava pool at 2432..2560: stay high until past it.
      { kind: "drop", stopX: 2760, dir: 1, landing: ICE_GROUND },
      { kind: "walk", target: 2770, dir: 1, final: true }
    ]
  },
  {
    levelId: "fire-01",
    fireGems: 5,
    iceGems: 5,
    fire: [
      {
        kind: "jump",
        trigger: 314,
        takeoffMin: 284,
        takeoffMax: 345,
        dir: 1,
        landing: zone("fire-step-1", 384, 160, 568)
      },
      { kind: "walk", target: 460, dir: 1 },
      {
        kind: "jump",
        trigger: 516,
        takeoffMin: 495,
        takeoffMax: 544,
        dir: 1,
        landing: zone("fire-step-2", 608, 160, 480)
      },
      { kind: "walk", target: 680, dir: 1 },
      {
        kind: "jump",
        trigger: 736,
        takeoffMin: 700,
        takeoffMax: 768,
        dir: 1,
        landing: zone("fire-step-3", 832, 192, 416)
      },
      { kind: "walk", target: 910, dir: 1 },
      {
        kind: "jump",
        trigger: 956,
        takeoffMin: 920,
        takeoffMax: 1000,
        dir: 1,
        landing: zone("fire-step-4", 1088, 160, 480)
      },
      { kind: "walk", target: 1184, dir: 1 },
      {
        kind: "jump",
        trigger: 1196,
        takeoffMin: 1160,
        takeoffMax: 1240,
        dir: 1,
        landing: zone("fire-step-5", 1312, 192, 544)
      },
      { kind: "walk", target: 1400, dir: 1 },
      {
        kind: "jump",
        trigger: 1468,
        takeoffMin: 1434,
        takeoffMax: 1504,
        dir: 1,
        landing: zone("fire-step-6", 1568, 160, 480)
      },
      { kind: "walk", target: 1640, dir: 1 },
      {
        kind: "jump",
        trigger: 1696,
        takeoffMin: 1660,
        takeoffMax: 1728,
        dir: 1,
        landing: zone("fire-step-7", 1792, 192, 416)
      },
      { kind: "walk", target: 1880, dir: 1 },
      {
        kind: "jump",
        trigger: 1936,
        takeoffMin: 1900,
        takeoffMax: 1980,
        dir: 1,
        landing: zone("fire-step-8", 2048, 160, 480)
      },
      { kind: "walk", target: 2144, dir: 1 },
      {
        kind: "jump",
        trigger: 2156,
        takeoffMin: 2120,
        takeoffMax: 2200,
        dir: 1,
        landing: zone("fire-step-9", 2272, 192, 544)
      },
      { kind: "walk", target: 2416, dir: 1 },
      {
        kind: "jump",
        trigger: 2428,
        takeoffMin: 2398,
        takeoffMax: 2464,
        dir: 1,
        landing: zone("fire-step-10", 2528, 160, 480)
      },
      { kind: "walk", target: 2644, dir: 1 },
      {
        kind: "jump",
        trigger: 2656,
        takeoffMin: 2622,
        takeoffMax: 2688,
        dir: 1,
        landing: zone("fire-step-11", 2752, 192, 416)
      },
      { kind: "walk", target: 2830, dir: 1 },
      // Fire is lava-immune: the final drop may land inside the last lava pool.
      { kind: "drop", stopX: 2960, dir: 1, landing: FIRE_GROUND },
      // Walk onto the fire exit (interaction rect 3012..3052, centre 3032).
      { kind: "walk", target: 3025, dir: 1, final: true }
    ],
    ice: [
      {
        kind: "jump",
        trigger: 314,
        takeoffMin: 284,
        takeoffMax: 345,
        dir: 1,
        landing: zone("fire-step-1", 384, 160, 568)
      },
      { kind: "walk", target: 504, dir: 1 },
      {
        kind: "jump",
        trigger: 516,
        takeoffMin: 498,
        takeoffMax: 544,
        dir: 1,
        landing: zone("fire-step-2", 608, 160, 480)
      },
      { kind: "walk", target: 680, dir: 1 },
      {
        kind: "jump",
        trigger: 736,
        takeoffMin: 700,
        takeoffMax: 768,
        dir: 1,
        landing: zone("fire-step-3", 832, 192, 416)
      },
      { kind: "walk", target: 944, dir: 1 },
      {
        kind: "jump",
        trigger: 956,
        takeoffMin: 920,
        takeoffMax: 1000,
        dir: 1,
        landing: zone("fire-step-4", 1088, 160, 480)
      },
      { kind: "walk", target: 1150, dir: 1 },
      {
        kind: "jump",
        trigger: 1196,
        takeoffMin: 1160,
        takeoffMax: 1240,
        dir: 1,
        landing: zone("fire-step-5", 1312, 192, 544)
      },
      { kind: "walk", target: 1456, dir: 1 },
      {
        kind: "jump",
        trigger: 1468,
        takeoffMin: 1437,
        takeoffMax: 1504,
        dir: 1,
        landing: zone("fire-step-6", 1568, 160, 480)
      },
      { kind: "walk", target: 1640, dir: 1 },
      {
        kind: "jump",
        trigger: 1696,
        takeoffMin: 1660,
        takeoffMax: 1728,
        dir: 1,
        landing: zone("fire-step-7", 1792, 192, 416)
      },
      { kind: "walk", target: 1924, dir: 1 },
      {
        kind: "jump",
        trigger: 1936,
        takeoffMin: 1900,
        takeoffMax: 1980,
        dir: 1,
        landing: zone("fire-step-8", 2048, 160, 480)
      },
      { kind: "walk", target: 2120, dir: 1 },
      {
        kind: "jump",
        trigger: 2156,
        takeoffMin: 2120,
        takeoffMax: 2200,
        dir: 1,
        landing: zone("fire-step-9", 2272, 192, 544)
      },
      { kind: "walk", target: 2416, dir: 1 },
      {
        kind: "jump",
        trigger: 2428,
        takeoffMin: 2398,
        takeoffMax: 2464,
        dir: 1,
        landing: zone("fire-step-10", 2528, 160, 480)
      },
      { kind: "walk", target: 2600, dir: 1 },
      {
        kind: "jump",
        trigger: 2656,
        takeoffMin: 2620,
        takeoffMax: 2688,
        dir: 1,
        landing: zone("fire-step-11", 2752, 192, 416)
      },
      { kind: "walk", target: 2900, dir: 1 },
      // Ice must land past the last lava pool (2848..3008): release at 3020.
      { kind: "drop", stopX: 3020, dir: 1, landing: FIRE_GROUND },
      { kind: "walk", target: 3100, dir: 1, final: true }
    ]
  }
];
