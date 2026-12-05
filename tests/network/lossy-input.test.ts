/**
 * Phase 6 exit criteria, part 1: 3% packet loss and 80 ms jitter must not produce wall clipping,
 * duplicate deaths, or false level completion.
 *
 * The real `Room` is driven by simulated time only. Inputs travel through a seeded channel that
 * drops ~3% of frames, duplicates some, reorders them via 0-80 ms jitter, and delivers them in a
 * shuffled order. The assertions cover the whole run, not just the end state:
 *
 *  - no body ever overlaps a solid (non-one-way) platform after a tick;
 *  - every contiguous lethal-hazard contact yields exactly one `player-died` event;
 *  - any clear happens only while both players are alive on their exits with all their gems.
 */
import { describe, expect, it } from "vitest";
import type { Level } from "@forest-ice-fire/shared";
import {
  countDeaths,
  mulberry32,
  runLossySimulation,
  type Intent,
  type IntentContext,
  type LossyChannelOptions
} from "./harness.js";
import { makeCompletionLevel, makeGemGatedLevel, makeStressLevel } from "./fixtures.js";

/** 3% loss, 80 ms jitter, ~2% duplication: the stated weak-network envelope. */
const WEAK_NETWORK: LossyChannelOptions = {
  dropRate: 0.03,
  duplicateRate: 0.02,
  maxJitterMs: 80
};

const SEEDS = [0x51ed270b, 0x0badf00d, 0xdecafbad] as const;

/** Run long enough for countdown + repeated hazard contacts + several clears. */
const TOTAL_TICKS = 60 * 90;

/** Random-walk policy: keeps the body moving and jumping so it meets hazards and walls. */
function wander(context: IntentContext): Intent {
  const roll = context.rng();
  const axis: -1 | 0 | 1 = roll < 0.4 ? 1 : roll < 0.6 ? -1 : 0;
  return { axis, jumpPressed: context.rng() < 0.15 };
}

/**
 * Walk to a per-player standing spot centred on that player's exit, with a small deadband so
 * transport jitter cannot leave the body stranded past the exit. The 60-tick hold can then
 * accumulate, which is what a legitimate clear requires.
 */
function seekOwnExit(context: IntentContext): Intent {
  const center = context.playerId === "host" ? 530 : 650;
  const x = context.player?.x ?? center;
  const delta = center - x;
  const axis: -1 | 0 | 1 = delta > 8 ? 1 : delta < -8 ? -1 : 0;
  return { axis, jumpPressed: false };
}

function expectNoInvariantFailures(
  result: ReturnType<typeof runLossySimulation>,
  label: string
): void {
  expect(result.invariants.getFailures(), `${label}: invariant failures`).toEqual([]);
}

function expectNoDuplicateDeaths(
  result: ReturnType<typeof runLossySimulation>,
  label: string
): void {
  for (const playerId of ["host", "guest"] as const) {
    const episodes = result.invariants.getEpisodeStarts(playerId);
    const deaths = result.invariants.getDeathTicks(playerId);
    // Every death must belong to an observed hazard contact, and every contact kills once.
    expect(deaths.length, `${label}: ${playerId} deaths vs contacts`).toBe(episodes.length);
    expect(countDeaths(result.context.events, playerId), `${label}: ${playerId} death events`).toBe(
      deaths.length
    );
    // Deaths inside a single contiguous contact must be strictly increasing (one per episode).
    expect(new Set(deaths).size, `${label}: ${playerId} duplicate death ticks`).toBe(deaths.length);
  }
}

describe("weak network: 3% loss and 80 ms jitter", () => {
  for (const seed of SEEDS) {
    it(`seed ${seed.toString(16)}: no wall clipping and one death per hazard contact`, () => {
      const result = runLossySimulation({
        levels: [makeStressLevel()],
        seed,
        totalTicks: TOTAL_TICKS,
        frameIntervalTicks: 2,
        channel: WEAK_NETWORK,
        intent: wander
      });

      // Sanity: the simulation actually exercised the failure modes it claims to cover.
      expect(result.channelStats.dropped, "dropped frames").toBeGreaterThan(0);
      expect(result.channelStats.duplicated, "duplicated frames").toBeGreaterThan(0);
      expect(result.channelStats.maxDelayTicks, "jitter ticks").toBeGreaterThan(0);
      const totalContacts = ["host", "guest"].reduce(
        (sum, playerId) => sum + result.invariants.getEpisodeStarts(playerId).length,
        0
      );
      expect(totalContacts, "hazard contacts").toBeGreaterThan(0);
      const totalDeaths =
        countDeaths(result.context.events, "host") + countDeaths(result.context.events, "guest");
      expect(totalDeaths, "deaths").toBeGreaterThan(0);

      expectNoInvariantFailures(result, `seed ${seed.toString(16)}`);
      expectNoDuplicateDeaths(result, `seed ${seed.toString(16)}`);
    });

    it(`seed ${seed.toString(16)}: completion is never reported early`, () => {
      const result = runLossySimulation({
        levels: [makeCompletionLevel()],
        seed,
        totalTicks: TOTAL_TICKS,
        frameIntervalTicks: 2,
        channel: WEAK_NETWORK,
        intent: seekOwnExit
      });

      // A legitimate clear must occur, and the invariant checker verifies its preconditions.
      const clears = result.context.events.filter(
        (emitted) => emitted.event === "match:level-cleared" || emitted.event === "match:completed"
      );
      expect(clears.length, `completion seed ${seed.toString(16)}: clear events`).toBeGreaterThan(
        0
      );
      expect(result.invariants.clearChecks).toBeGreaterThan(0);
      expectNoInvariantFailures(result, `completion seed ${seed.toString(16)}`);
      expectNoDuplicateDeaths(result, `completion seed ${seed.toString(16)}`);
    });
  }

  it("rejects a clear when a player is on its exit without all of its gems", () => {
    const level: Level = makeGemGatedLevel();
    const result = runLossySimulation({
      levels: [level],
      seed: SEEDS[0],
      totalTicks: TOTAL_TICKS,
      frameIntervalTicks: 2,
      channel: WEAK_NETWORK,
      intent: seekOwnExit
    });

    const cleared = result.context.events.filter(
      (emitted) => emitted.event === "match:level-cleared" || emitted.event === "match:completed"
    );
    expect(cleared, "gem-gated level must not clear").toEqual([]);
    // Both players did reach and stand on their exits, so the absence of a clear is meaningful:
    // the only thing missing is the fire gem, which sits behind the spawn.
    expect(result.invariants.getArmedPlayerIds()).toEqual(["host", "guest"]);
    // Ice collected its gem and completed the 60-tick hold; fire did not, so the hold is 0.
    expect(result.invariants.maxExitHoldTicks).toEqual([0, 60]);
    expectNoInvariantFailures(result, "gem-gated");
  });

  it("is reproducible: identical seed and policy produce identical event traces", () => {
    const options = {
      levels: [makeStressLevel()],
      seed: 0x1234abcd,
      totalTicks: 60 * 30,
      frameIntervalTicks: 2,
      channel: WEAK_NETWORK,
      intent: wander
    };
    const first = runLossySimulation(options);
    const second = runLossySimulation(options);
    const trace = (result: ReturnType<typeof runLossySimulation>) =>
      result.context.events.map((emitted) => `${emitted.event}@${emitted.atMs}`);
    expect(trace(second)).toEqual(trace(first));
    expect(second.channelStats).toEqual(first.channelStats);
  });

  it("keeps the seeded generator deterministic across instances", () => {
    const left = mulberry32(42);
    const right = mulberry32(42);
    const leftValues = Array.from({ length: 8 }, () => left());
    const rightValues = Array.from({ length: 8 }, () => right());
    expect(rightValues).toEqual(leftValues);
    expect(new Set(leftValues).size).toBe(leftValues.length);
  });
});
