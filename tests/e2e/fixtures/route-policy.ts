/**
 * Shared route-driving policy for the three-level full run.
 *
 * The browser driver (`full-run-driver.ts`) and the offline verifier
 * (`tests/verify-routes.test.ts`) must make *exactly* the same decisions, otherwise the
 * offline verification says one thing and the browser does another. Both therefore drive the
 * route through this module: the browser binds it to real keyboard events, the verifier
 * binds it to the shared simulation.
 *
 * ## Why the direction key is released early
 *
 * The character's horizontal velocity is set directly from the input every tick
 * (`stepCharacter` assigns `velocityX = horizontal * moveSpeedPerTick`), so the character
 * stops dead the moment the server processes the "no direction" input - there is no inertia
 * and no friction. A character that is still holding the direction key when it lands keeps
 * running until the release reaches the server, which is one network round trip plus one
 * server tick of travel (tens of pixels).
 *
 * The policy therefore releases the direction key at a *position* threshold while the
 * character is still in the air. From that moment the character no longer advances
 * horizontally, so it falls straight down onto the platform below. The landing position is
 * then pinned by the threshold instead of being whatever the network latency happened to
 * produce, which is what makes the run reproducible.
 */

export interface LandingZone {
  /** Platform id from shared level data, for failure messages. */
  platform: string;
  /** Platform horizontal span [minX, maxX). */
  minX: number;
  /** Platform surface y. */
  top: number;
}

export type RouteDirection = 1 | -1;
export type RouteControlKey = "left" | "right" | "jump";

/**
 * The observations and primitives the policy needs.
 *
 * `waitFor*` are named operations rather than arbitrary predicates because the browser
 * implementation has to run them inside the page (a closure cannot cross the CDP boundary).
 */
export interface RouteWorld {
  /** Server-authoritative x. */
  readonly authoritativeX: number;
  /** Predicted (rendered) x, which is what every position threshold is measured against. */
  readonly predictedX: number;
  /** Server-authoritative y (top-left of the body). */
  readonly authoritativeY: number;
  /** Server-authoritative grounded flag. */
  readonly grounded: boolean;
  readonly alive: boolean;
  readonly deaths: number;
  /** Authoritative exit hold ticks for the local player. */
  readonly exitHoldTicks: number;

  press(key: RouteControlKey): Promise<void>;
  release(key: RouteControlKey): Promise<void>;
  /**
   * Re-read the observations.
   *
   * Diagnostics must call this before printing: the browser binding caches the view inside the
   * `waitFor*` helpers, so a log line printed without a refresh reports whatever the previous
   * wait happened to see - which is not where the character actually is.
   */
  refresh(): Promise<unknown>;

  /** Wait until the predicted x crosses `threshold` in the direction of travel. */
  waitForPredictedX(threshold: number, dir: RouteDirection): Promise<void>;
  /**
   * Wait until the predicted x crosses `threshold`, or the character lands first.
   *
   * A jump can be stopped short of its release threshold by the target platform's side wall:
   * the body hits the wall, falls straight down and is grounded before it ever reaches the
   * release x. Waiting only for the threshold would then hang forever, so the release is
   * treated as "threshold reached or already down", exactly as a human driver would let go.
   */
  waitForPredictedXOrGrounded(threshold: number, dir: RouteDirection): Promise<void>;
  /** Wait until the authoritative character rests on `zone`. Rejects if it never does. */
  waitForAuthoritativeLanding(zone: LandingZone): Promise<void>;
  /** Wait until a dead character has respawned and is controllable again. */
  waitForRespawn(): Promise<void>;
  /**
   * Wait until the character is airborne.
   *
   * The jump press has to travel through the transport before it becomes a takeoff, so for
   * the first few ticks after pressing jump the character is still standing on the launch
   * platform. Waiting for `grounded === false` is how the driver tells "the jump has started"
   * apart from "the jump has not been applied yet".
   */
  waitForAirborne(): Promise<void>;
  /** Wait until the authoritative horizontal velocity settles to zero. */
  waitForRest(): Promise<void>;
  /**
   * Wait until the predicted (rendered) position has caught up with the authoritative one.
   *
   * The client predicts forward from the last acknowledged snapshot and replays its pending
   * inputs, so after a direction-key release the prediction stops at the release threshold while
   * the server slides past it until the release arrives. `waitForRest` only observes the
   * authoritative velocity, so it returns with the prediction still ~30 px short of where the
   * body actually came to rest. Any position threshold taken immediately afterwards is then
   * measured against the stale prediction and fires that far early - which is exactly how a
   * jump ends up taking off 37 px before the route's trigger and clipping the platform's edge.
   *
   * Waiting for the two to agree costs one snapshot interval and makes every following
   * threshold exact.
   */
  waitForSynced(): Promise<void>;
  /** Wait until the authoritative exit hold starts advancing; false on timeout. */
  waitForExitHold(): Promise<boolean>;
}

export const BODY_WIDTH = 22;
export const BODY_HEIGHT = 30;

export function directionKey(dir: RouteDirection): RouteControlKey {
  return dir === 1 ? "right" : "left";
}

/**
 * Walk until the character reaches `target`, then release the direction key.
 *
 * The direction is chosen from where the character actually stands, not from a value baked into
 * the route data. A route's `dir` was solved against one set of landing positions; once a jump
 * lands further along than when the route was authored, a hard-coded "walk right to 543" is
 * already behind the character and `waitForPredictedX` returns immediately, so the walk collects
 * nothing. Deriving the direction from the live position keeps a walk correct wherever the
 * previous segment happened to leave the body.
 */
export async function walkTo(
  world: RouteWorld,
  target: number,
  dir: RouteDirection
): Promise<void> {
  // `dir` is kept in the signature for readability at the call sites; the actual approach uses
  // whichever direction the character needs.
  const approachDir: RouteDirection = world.authoritativeX <= target ? 1 : -1;
  const key = directionKey(approachDir);
  await world.press(key);
  await world.waitForPredictedX(target, approachDir);
  await world.release(key);
  await world.waitForRest();
  // The release slides past the predicted stop; re-sync before the next threshold is measured.
  await world.waitForSynced();
  void dir;
}

/**
 * The target x the landing is aimed at: the centre of the platform's usable stance, capped by
 * the deepest point the solved hop can actually reach.
 *
 * `preferred` is the release point the route was solved with, which is by construction reachable
 * from the standing takeoff. Some hops cannot reach the platform centre at all - the flight arc
 * runs out of horizontal travel first - and aiming past the reachable point can never converge:
 * the closed loop keeps pushing the release later and the body simply falls off the arc's end.
 * Capping the aim at `preferred` keeps it reachable; the centre is still preferred whenever it
 * lies within reach, because it leaves the largest margin on both sides.
 */
function landingAim(zone: LandingZone, preferred: number): number {
  const centre = zone.minX + (zone.maxX - zone.minX - BODY_WIDTH) / 2;
  return Math.min(centre, preferred);
}

/**
 * The rightward release slide last observed, in pixels.
 *
 * A released character keeps moving until the "no direction" input reaches the server, so it
 * comes to rest a little past the release threshold. The distance is the input latency times the
 * move speed and drifts with frame timing, so it cannot be a constant - but it is close enough
 * between successive walks in one run to *predict* the next release point, and the closed loop
 * corrects the prediction from what actually happened. Module state is fine: one driver (browser
 * or offline) runs one route at a time.
 */
let measuredSlide = 6;

/**
 * Walk to `targetX` and come to rest there, closing the loop on the *authoritative* x.
 *
 * ## Why a closed loop
 *
 * A released character keeps moving until the "no direction" input reaches the server, so an
 * open-loop "walk until the prediction reaches X, then release" stops a variable distance past
 * X. The distance is the input latency times the move speed, and it drifts run to run.
 *
 * ## Why the loop tolerates a few pixels
 *
 * The takeoff only has to sit inside the solved hop's takeoff window, which is tens of pixels
 * wide, and the landing itself is closed loop. The browser's release-to-rest mapping is also
 * noisy - the threshold fires on the client's animation frame but the rest depends on which
 * server tick the release lands in - so insisting on a tighter target makes the loop oscillate
 * between quantised outcomes instead of converging.
 *
 * ## Why every step stays on the platform
 *
 * A walk that slides past the right edge drops the body to the ground below the platform, where
 * the jump can no longer reach the ledge and every later attempt fails from the wrong layer. The
 * release point is therefore clamped so that even the worst observed slide keeps the body on the
 * platform, and the re-approach retreat is clamped the same way.
 */
export async function standAt(
  world: RouteWorld,
  targetX: number,
  context: string,
  source?: LandingZone
): Promise<void> {
  const TOLERANCE = 8;
  /** Upper bound on how far a release slides, for keeping the walk on the platform. */
  const SLIDE_BOUND = 24;
  /**
   * The resting body must stay *fully* on the platform for every step, including the step-back
   * walk.
   *
   * A body is only supported while part of it overlaps the platform, but a walk released near an
   * edge keeps sliding after the release reaches the server. If the release point leaves only a
   * pixel or two of overlap, that slide carries the body past the edge and it drops to the ground
   * below the platform - where the jump can no longer reach the ledge. Keeping the whole body
   * inside, with a margin, means no walk can fall off either side.
   */
  const leftLimit = source ? source.minX + 4 : Number.NEGATIVE_INFINITY;
  const rightLimit = source ? source.maxX - BODY_WIDTH - 4 : Number.POSITIVE_INFINITY;
  // The release point is pulled back by the slide so the *resting* body lands on the target; the
  // limits above bound where that resting body may be.
  const clampRelease = (release: number): number =>
    Math.min(Math.max(release, leftLimit), Math.max(rightLimit, leftLimit));

  let bestX = world.authoritativeX;
  let bestError = Math.abs(bestX - targetX);
  for (let attempt = 0; attempt < 10; attempt += 1) {
    if (bestError <= TOLERANCE) {
      if (Math.abs(world.authoritativeX - targetX) > TOLERANCE) {
        await walkTo(world, bestX, targetX >= world.authoritativeX ? 1 : -1);
      }
      return;
    }
    const slide = Math.min(measuredSlide, SLIDE_BOUND);
    let release = clampRelease(targetX - slide);
    // If the body is already at or past the release point, step back first - far enough that the
    // following rightward walk can stop at the release point instead of running past it again.
    // The step-back target is itself clamped inside the platform, so it can never walk off the
    // left edge.
    if (world.authoritativeX >= release) {
      const backTo = clampRelease(release - (slide + 20));
      if (backTo < world.authoritativeX - 1) {
        await world.press("left");
        await world.waitForPredictedX(backTo, -1);
        await world.release("left");
        await world.waitForRest();
        await world.waitForSynced();
        release = clampRelease(targetX - slide);
      }
    }
    await world.press("right");
    await world.waitForPredictedX(release, 1);
    await world.release("right");
    await world.waitForRest();
    await world.waitForSynced();
    if (process.env.FIF_ROUTE_LOG === "1") {
      console.log(
        `      standAt ${context} attempt ${attempt}: target=${targetX.toFixed(1)} release=${release.toFixed(1)} ` +
          `auth=${world.authoritativeX.toFixed(1)} pred=${world.predictedX.toFixed(1)}`
      );
    }
    if (source && Math.abs(world.authoritativeY - (source.top - BODY_HEIGHT)) >= 0.6) {
      throw new Error(
        `${context}: walked off ${source.platform} while lining up ` +
          `(resting (${world.authoritativeX.toFixed(1)},${world.authoritativeY.toFixed(1)}))`
      );
    }
    measuredSlide = Math.max(0, world.authoritativeX - release);
    const error = Math.abs(world.authoritativeX - targetX);
    if (error < bestError) {
      bestError = error;
      bestX = world.authoritativeX;
    }
  }
  if (bestError <= TOLERANCE * 2) return;
  throw new Error(
    `${context}: could not stand at ${targetX.toFixed(1)} (closest ${bestX.toFixed(1)}, ${bestError.toFixed(1)} px off)`
  );
}

/**
 * Jump to `landing` from a *standing* takeoff, closing the loop on the observed landing.
 *
 * ## Why the takeoff is from a standstill
 *
 * The previous driver ran along the source platform and pressed jump at a predicted-x trigger.
 * The press travels from the test process through the page, the input sender and the server,
 * and by the time it is applied the character has run another 20-40 px. Several triggers sit
 * only ~16 px inside the source platform's edge, so the character ran off the edge and fell
 * before the jump was ever applied - the run then retried from the ground below the platform,
 * where the jump can never reach the ledge, and failed all five attempts.
 *
 * Standing still removes the dependence on that latency: the character walks to the takeoff
 * point and stops (closed loop on the authoritative x), then presses jump and the direction key
 * back to back with nothing awaited in between, so both land in the same input sample and the
 * server applies them on one tick. The takeoff x is therefore the route's trigger exactly,
 * regardless of how long the press took to arrive - the body is already at rest there, so it
 * cannot drift while the press is in flight.
 *
 * ## Why the landing is still closed loop
 *
 * `stepCharacter` sets the horizontal velocity from the input every tick with no inertia, so
 * the direction key released in the air stops the character dead and it falls straight down.
 * The landing is pinned by the release position - but the release itself takes a round trip to
 * apply, and that latency drifts. The driver therefore compares the actual resting x with the
 * aim and feeds the error back into the next attempt's release threshold; one or two
 * corrections converge whatever the latency is.
 */
export async function runJump(
  world: RouteWorld,
  segment: {
    trigger: number;
    releaseX: number;
    dir: RouteDirection;
    landing: LandingZone;
    /** The platform the jump launches from. Used to keep the line-up walk on the platform. */
    source?: LandingZone;
  },
  context: string
): Promise<void> {
  const key = directionKey(segment.dir);
  const aim = landingAim(segment.landing, segment.releaseX);
  // The solved release point is already near the aim; start from its offset so the first
  // attempt is usually the one that lands.
  let releaseOffset = segment.releaseX - aim;
  /** Correction to the takeoff x, used when a hop lands below the target (hit the side wall). */
  let triggerOffset = 0;

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const startedAlive = world.alive;
    // Re-establish the takeoff position *every* attempt, so the takeoff x is the same no matter
    // where the previous segment happened to stop.
    await standAt(world, segment.trigger + triggerOffset, `${context} takeoff`, segment.source);

    // Jump and direction are pressed back to back from a standstill, and nothing is awaited in
    // between: the jump press is what leaves the ground at exactly the takeoff x, and the
    // direction press must be in the same sample (or the next) so the character starts moving
    // on the launch tick instead of losing flight time. Waiting for `waitForAirborne` *before*
    // pressing the direction key would waste several frames of the arc on a vertical rise.
    // Pressing the direction key during the approach - as the previous driver did - is what let
    // the character run off the ledge while the jump press was still in flight.
    await world.press("jump");
    await world.press(key);
    await world.waitForAirborne();
    if (process.env.FIF_ROUTE_LOG === "1") {
      await world.refresh();
      console.log(
        `    takeoff attempt ${attempt}: auth=${world.authoritativeX.toFixed(1)} ` +
          `y=${world.authoritativeY.toFixed(1)}`
      );
    }
    // Watch the release threshold only once airborne: before the jump is applied the character
    // is still standing on the launch platform.
    await world.waitForPredictedXOrGrounded(aim + releaseOffset, segment.dir);
    await world.release(key);

    const landed = await world.waitForAuthoritativeLanding(segment.landing).then(
      () => true,
      () => false
    );
    if (process.env.FIF_ROUTE_LOG === "1") {
      console.log(
        `    attempt ${attempt}: releaseAt=${(aim + releaseOffset).toFixed(1)} landed=${landed} ` +
          `restX=${world.authoritativeX.toFixed(1)} restY=${world.authoritativeY.toFixed(1)} ` +
          `grounded=${world.grounded} alive=${world.alive} zone=[${segment.landing.minX}..${segment.landing.maxX}]@${segment.landing.top}`
      );
    }
    // Release the jump key whatever happened: the sampler only reports a press edge on a
    // key-down transition, so a stuck jump key would silently turn every later jump into a
    // no-op. It is released after landing, never mid-air, because releasing it early applies
    // the jump-cut multiplier and shortens the jump.
    await world.release("jump");
    await world.waitForRest();
    await world.waitForSynced();

    if (landed) {
      expectOnLandingZone(world, segment.landing, context);
      return;
    }

    if (!world.alive && startedAlive) {
      // Died on the way (fell into a gap or a hazard) and respawned; wait for the respawn to
      // complete before walking back up to the takeoff.
      await world.waitForRespawn();
      continue;
    }

    // Landed somewhere, just not on the target. Two things can be wrong, and they need
    // different corrections:
    //
    //   - it came to rest *below* the target's surface: the jump never cleared the platform
    //     and the body fell to the ground underneath it. That is a takeoff problem - the
    //     character was too close to the edge to rise above the platform before reaching its
    //     side wall - so the takeoff is moved *earlier* on the next attempt.
    //   - it came to rest at the right height but off the aim: the release pinned the landing
    //     short or past, so the release point is corrected by the observed error.
    const clearedHeight = world.authoritativeY <= segment.landing.top - BODY_HEIGHT + 0.6;
    if (!clearedHeight) {
      triggerOffset -= 16;
    } else {
      releaseOffset += aim - world.authoritativeX;
    }
  }

  throw new Error(
    `${context}: could not land on ${segment.landing.platform} after 5 attempts ` +
      `(resting (${world.authoritativeX.toFixed(1)},${world.authoritativeY.toFixed(1)}), ` +
      `zone [${segment.landing.minX}..${segment.landing.maxX}] top ${segment.landing.top}, ` +
      `need y ${(segment.landing.top - BODY_HEIGHT).toFixed(1)})`
  );
}

/** Walk off a ledge: release the direction key at `stopX` and fall straight down. */
export async function runDrop(
  world: RouteWorld,
  segment: {
    stopX: number;
    dir: RouteDirection;
    landing: LandingZone;
  },
  context: string
): Promise<void> {
  const key = directionKey(segment.dir);
  await world.press(key);
  await world.waitForPredictedX(segment.stopX, segment.dir);
  await world.release(key);
  await world.waitForAuthoritativeLanding(segment.landing);
  await world.waitForRest();
  await world.waitForSynced();
  expectOnLandingZone(world, segment.landing, context);
}

/**
 * Stand on the exit until the server confirms that the exit hold is running.
 *
 * The exit interaction rect is only 40 px wide, so the resting place has to land inside
 * it exactly. A released character slides past the release point by the network round
 * trip, so the release point is corrected by the measured slide and the approach is
 * repeated.
 */
export async function standOnExit(
  world: RouteWorld,
  target: number,
  // The route's nominal direction is no longer used: the exit is approached from whichever
  // side the character happens to be on. Kept in the signature so the route data stays
  // self-describing and the call sites stay symmetric.
  _dir: RouteDirection
): Promise<void> {
  // The exit is a narrow rect on the ground, and the character reaches it from either side
  // depending on where the preceding drop left it, so the approach direction is chosen from
  // where it actually stands rather than from the route's nominal direction.
  let release = target;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const approachDir: RouteDirection = world.authoritativeX < release ? 1 : -1;
    const approachKey = directionKey(approachDir);
    await world.press(approachKey);
    await world.waitForPredictedX(release, approachDir);
    await world.release(approachKey);
    await world.waitForRest();
    await world.waitForSynced();
    if (await world.waitForExitHold()) return;
    // Correct the release point by the error actually observed: a release that stopped short
    // has to be issued later, one that overshot earlier. (Subtracting the slide here instead
    // of the error is what made an earlier version walk steadily further past the exit.)
    release += release - world.authoritativeX;
  }
}

/** Assert that the character rests on `landing`. */
export function expectOnLandingZone(
  world: RouteWorld,
  landing: LandingZone,
  context: string
): void {
  const name = landing.platform;
  if (!world.grounded) throw new Error(`${context}: must be grounded on ${name}`);
  if (Math.abs(world.authoritativeY - (landing.top - BODY_HEIGHT)) >= 0.6) {
    throw new Error(`${context}: resting y on ${name}`);
  }
  if (world.authoritativeX + BODY_WIDTH <= landing.minX) {
    throw new Error(`${context}: body overlap with ${name}`);
  }
  if (world.authoritativeX >= landing.maxX) {
    throw new Error(`${context}: body overlap with ${name}`);
  }
}
