/**
 * Whole-route evaluator for the three-level two-player full run.
 *
 * ## Why the whole route is solved at once
 *
 * The route is a chain of "walk to X -> jump at Y -> land on Z -> walk to W -> ...". Every
 * segment's start position is the previous segment's end position, so the parameters are
 * coupled: moving one walk target shifts the takeoff of the next jump, which moves its
 * landing, which moves the next walk. Solving one segment at a time therefore produces
 * solutions that are individually optimal and jointly broken - the trap documented in section
 * 4.5 of the session handoff.
 *
 * This evaluator therefore runs a *complete route* through the offline replica and measures
 * every margin on that single run, sampling state on every tick. Any change anywhere in the
 * route shows up in the measurements of every later segment, which is exactly what makes the
 * coupling visible instead of hidden.
 *
 * The objective is the worst margin along the route:
 *
 *   - a jump's landing margin is the distance from the resting body to the closer edge of the
 *     target platform; a negative margin means the body hangs off the platform;
 *   - a gem's margin is the deepest overlap the body reaches with it on the path.
 */

import type { Element, Level } from "@forest-ice-fire/shared";
import { OfflineSession, type TransportOptions } from "./route-sim.js";
import type { RouteSegment } from "./e2e/fixtures/full-run-routes.js";
import {
  resetRoutePolicyState,
  runDrop,
  runJump,
  standAt,
  standOnExit
} from "./e2e/fixtures/route-policy.js";

/**
 * The route data is the single source of truth: the verifier and the browser driver both run
 * exactly these segments through the same policy, so what is verified here is what the browser
 * does. `RouteStep` is kept as an alias so existing imports keep working.
 */
export type RouteStep = RouteSegment;

export interface RouteEvaluation {
  /** The worst landing margin over all jumps, in pixels. */
  worstLandingMargin: number;
  /** The worst gem overlap over all gems the route must collect, in pixels. */
  worstGemMargin: number;
  /** The gems the route collected. */
  collectedGems: string[];
  /** The gems the route missed. */
  missingGems: string[];
  /** Whether the route reached its final landing zone. */
  reachedEnd: boolean;
  /** Whether the exit hold reached its full count on the final step. */
  exitHeld: boolean;
  /** The resting x after every segment, for diagnostics. */
  restPositions: number[];
  /** The margin of every segment, for diagnostics. */
  margins: number[];
  /** Human-readable trace of each segment's outcome. */
  trace: string[];
}

const BODY_WIDTH = 22;
const BODY_HEIGHT = 30;
const GEM_SIZE = 12;
const EXIT_HOLD_TICKS = 60;

function gemRect(
  level: Level,
  gemId: string
): { x: number; y: number; width: number; height: number } {
  const gem = level.gems.find((candidate) => candidate.id === gemId);
  if (!gem) throw new Error(`unknown gem ${gemId}`);
  return { x: gem.x, y: gem.y, width: GEM_SIZE, height: GEM_SIZE };
}

/**
 * Run a complete route through the offline simulation and measure every margin.
 *
 * The route is evaluated end to end, so a change anywhere shows up in the measurements of
 * every later segment - that is what makes the coupling visible.
 */
export async function evaluateRoute(
  level: Level,
  element: Element,
  steps: RouteStep[],
  transport?: TransportOptions
): Promise<RouteEvaluation> {
  resetRoutePolicyState();
  const session = new OfflineSession(level.id, element, transport);
  session.start();

  const collected = new Set<string>();
  const margins: number[] = [];
  const restPositions: number[] = [];
  const trace: string[] = [];
  let worstLandingMargin = Number.POSITIVE_INFINITY;
  let worstGemMargin = Number.POSITIVE_INFINITY;
  let reachedEnd = true;

  // Sample every tick: a gem is picked up the moment the body touches it, so the deepest
  // overlap usually happens mid-walk, not at a segment boundary.
  // Every gem of the element is measured, not only the ones the route declares: the level only
  // completes when the player holds *all* of its element's gems, so a route that silently skips
  // one would otherwise pass.
  const requiredGems = level.gems.filter((gem) => gem.element === element).map((gem) => gem.id);
  const gemTargets = requiredGems.map((id) => ({ id, rect: gemRect(level, id) }));
  // The pickup margin is the *deepest* overlap the body reaches with the gem, not the first
  // contact: a gem is picked up the instant the body touches it, so the first contact always
  // looks razor thin even when the body then walks straight through the middle of it. Tracking
  // the maximum keeps measuring after the pickup, which is what the robustness question needs.
  const deepestOverlap = new Map<string, number>();
  session.onTick = () => {
    const bx = session.authoritativeX;
    const by = session.authoritativeY;
    for (const { id, rect } of gemTargets) {
      const overlapX = Math.min(bx + BODY_WIDTH, rect.x + rect.width) - Math.max(bx, rect.x);
      const overlapY = Math.min(by + BODY_HEIGHT, rect.y + rect.height) - Math.max(by, rect.y);
      if (overlapX <= 0 || overlapY <= 0) continue;
      const overlap = Math.min(overlapX, overlapY);
      if (!collected.has(id)) {
        collected.add(id);
        trace.push(`  gem ${id} collected`);
      }
      const previous = deepestOverlap.get(id) ?? Number.NEGATIVE_INFINITY;
      if (overlap > previous) deepestOverlap.set(id, overlap);
    }
  };

  for (const [index, step] of steps.entries()) {
    try {
      // The *same* policy functions the browser driver uses. Duplicating the decision logic
      // here would let the two drift apart, and then a route could verify offline while
      // failing in the browser - which is exactly the failure mode this verifier exists to
      // prevent.
      if (step.kind === "walk") {
        if (index === steps.length - 1) {
          await standOnExit(session, step.target, step.dir);
        } else {
          await standAt(
            session,
            step.target,
            `segment ${index} walk`,
            step.landing,
            step.gemId ? 8 : 24
          );
        }
      } else if (step.kind === "jump") {
        // The launch platform is the previous segment's landing, so the line-up walk can be
        // kept on it.
        await runJump(
          session,
          { ...step, source: steps[index - 1]?.landing },
          `segment ${index} jump to ${step.landing.platform}`
        );
      } else {
        await runDrop(session, step, `segment ${index} drop to ${step.landing.platform}`);
      }
    } catch (error) {
      reachedEnd = false;
      trace.push(`  segment ${index} (${step.kind}) failed: ${(error as Error).message}`);
      restPositions.push(session.authoritativeX);
      break;
    }
    restPositions.push(session.authoritativeX);

    if (step.kind === "jump") {
      const bodyLeft = session.authoritativeX;
      const margin = Math.min(bodyLeft - step.landing.minX, step.landing.maxX - bodyLeft);
      margins.push(margin);
      worstLandingMargin = Math.min(worstLandingMargin, margin);
      trace.push(
        `  segment ${index} jump landed at x=${bodyLeft.toFixed(1)} on ${step.landing.platform}, margin ${margin.toFixed(1)}`
      );
    } else {
      trace.push(
        `  segment ${index} ${step.kind} rested at x=${session.authoritativeX.toFixed(1)}`
      );
    }
  }

  // Hold the final stance until the exit hold fills.
  let exitHeld = false;
  if (reachedEnd) {
    for (let tick = 0; tick < 300; tick += 1) {
      if (session.exitHoldTicks >= EXIT_HOLD_TICKS) {
        exitHeld = true;
        break;
      }
      session.advance();
    }
    trace.push(`  exit hold reached ${session.exitHoldTicks}/${EXIT_HOLD_TICKS}`);
  }

  for (const [id, overlap] of deepestOverlap) {
    margins.push(overlap);
    worstGemMargin = Math.min(worstGemMargin, overlap);
    trace.push(`  gem ${id} deepest overlap ${overlap.toFixed(1)}`);
  }
  return {
    worstLandingMargin: worstLandingMargin === Number.POSITIVE_INFINITY ? 0 : worstLandingMargin,
    worstGemMargin: worstGemMargin === Number.POSITIVE_INFINITY ? 0 : worstGemMargin,
    collectedGems: [...collected],
    missingGems: requiredGems.filter((id) => !collected.has(id)),
    reachedEnd,
    exitHeld,
    restPositions,
    margins,
    trace
  };
}
