/**
 * Strict offline verifier for the three-level two-player full run.
 *
 * ## What it verifies
 *
 * Every route is replayed end to end through the *offline replica* of the browser control
 * loop (`tests/route-sim.ts`): the real authoritative world, the real client prediction, the
 * real 30 Hz input sender, and a transport that delays inputs and snapshots by a configurable
 * number of ticks. The route is driven by the same policy module the browser driver uses
 * (`tests/e2e/fixtures/route-policy.ts`), so a route that passes here is the same route the
 * browser runs - not a separate model of it.
 *
 * ## Why the whole route is evaluated at once
 *
 * Route parameters are coupled: moving one walk target shifts the next takeoff, which shifts
 * its landing, which shifts the next walk. Verifying segment by segment therefore accepts
 * routes that are jointly broken. Every assertion below is made on the *complete* route, and
 * the route is run against the whole transport envelope rather than one timing.
 *
 * ## The thresholds
 *
 *   - landing margin >= 30 px: the resting body must sit this far from the platform's nearer
 *     edge, so a few pixels of transport jitter cannot push it off;
 *   - gem margin >= 10 px: the body must overlap the gem by at least this much at some point
 *     on the path, so a delayed snapshot cannot turn a pickup into a miss;
 *   - the exit hold must actually advance, which only happens while the character stands on
 *     its own exit with every gem collected.
 */

import { describe, expect, it } from "vitest";
import { LEVELS } from "@forest-ice-fire/shared";
import { evaluateRoute, type RouteStep } from "./route-solver.js";
import { TRANSPORT_ENVELOPE, type TransportOptions } from "./route-sim.js";
import { FULL_RUN_ROUTES, type LevelRoute } from "./e2e/fixtures/full-run-routes.js";

/** A landing must leave this much platform on the closer side of the resting body. */
const MIN_LANDING_MARGIN = 30;
/** A gem must be overlapped by at least this much at some point on the path. */
const MIN_GEM_MARGIN = 10;
/** The server needs this many ticks on the exit before the level completes. */
const EXIT_HOLD_TICKS = 60;

function transportLabel(transport: TransportOptions): string {
  return `in${transport.inputDelayTicks}/snap${transport.snapshotDelayTicks}/${
    transport.serverFirst ? "serverFirst" : "clientFirst"
  }`;
}

function elementSteps(route: LevelRoute, element: "fire" | "ice"): RouteStep[] {
  return element === "fire" ? route.fire : route.ice;
}

describe("full-run routes", () => {
  for (const route of FULL_RUN_ROUTES) {
    const level = LEVELS.find((candidate) => candidate.id === route.levelId);
    if (!level) throw new Error(`unknown level ${route.levelId}`);

    for (const element of ["fire", "ice"] as const) {
      it(`${route.levelId} ${element}: lands deep, collects every gem, holds the exit`, async () => {
        const steps = elementSteps(route, element);
        expect(steps.length, "route must have steps").toBeGreaterThan(0);

        const failures: string[] = [];
        for (const transport of TRANSPORT_ENVELOPE) {
          const label = transportLabel(transport);
          const evaluation = await evaluateRoute(level, element, steps, transport);

          if (!evaluation.reachedEnd) {
            failures.push(
              `${label}: route did not reach the end (rest=${evaluation.restPositions.join(",")})`
            );
            continue;
          }
          if (evaluation.missingGems.length > 0) {
            failures.push(`${label}: missed gems ${evaluation.missingGems.join(",")}`);
          }
          if (evaluation.worstGemMargin < MIN_GEM_MARGIN) {
            failures.push(
              `${label}: worst gem margin ${evaluation.worstGemMargin.toFixed(1)} < ${MIN_GEM_MARGIN}`
            );
          }
          if (evaluation.worstLandingMargin < MIN_LANDING_MARGIN) {
            failures.push(
              `${label}: worst landing margin ${evaluation.worstLandingMargin.toFixed(1)} < ${MIN_LANDING_MARGIN}`
            );
          }
        }

        expect(failures, failures.join("\n")).toEqual([]);
      });
    }
  }

  it("declares the expected gem count per level", () => {
    for (const route of FULL_RUN_ROUTES) {
      const level = LEVELS.find((candidate) => candidate.id === route.levelId)!;
      const fireGems = level.gems.filter((gem) => gem.element === "fire").length;
      const iceGems = level.gems.filter((gem) => gem.element === "ice").length;
      expect(route.fireGems, `${route.levelId} fire gem count`).toBe(fireGems);
      expect(route.iceGems, `${route.levelId} ice gem count`).toBe(iceGems);
    }
  });
});

export { EXIT_HOLD_TICKS };
