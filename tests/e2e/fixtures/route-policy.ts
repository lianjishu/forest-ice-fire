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
  /**
   * Worst-case distance the body travels after the direction key is released, in pixels.
   *
   * The policy keeps a walk's release point this far from a platform edge, so even the worst
   * slide cannot carry the body off. It is a property of the *transport*, not the route: the
   * offline replica's inputs arrive within a few ticks (a handful of pixels), while the
   * browser's round trip plus animation-frame quantisation slides the body 40-50 px.
   */
  readonly slideBound: number;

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
 * Release slides last observed in each direction, in pixels.
 *
 * A released character keeps moving until the "no direction" input reaches the server, so it
 * comes to rest a little past the release threshold. The distance is the input latency times the
 * move speed and drifts with frame timing, so it cannot be a constant - but it is close enough
 * between successive walks in one run to *predict* the next release point, and the closed loop
 * corrects the prediction from what actually happened. Module state is fine: one driver (browser
 * or offline) runs one route at a time.
 */
const measuredSlides: Record<RouteDirection, number> = { 1: 6, "-1": 6 };

export function resetRoutePolicyState(): void {
  measuredSlides[1] = 6;
  measuredSlides[-1] = 6;
}

async function moveAndMeasure(
  world: RouteWorld,
  dir: RouteDirection,
  release: number,
  source: LandingZone | undefined,
  context: string
): Promise<void> {
  const key = directionKey(dir);
  await world.press(key);
  await world.waitForPredictedX(release, dir);
  await world.release(key);
  await world.waitForRest();
  await world.waitForSynced();
  const slide = dir === 1 ? world.authoritativeX - release : release - world.authoritativeX;
  measuredSlides[dir] = Math.max(0, slide);
  if (source && Math.abs(world.authoritativeY - (source.top - BODY_HEIGHT)) >= 0.6) {
    throw new Error(
      `${context}: walked off ${source.platform} ` +
        `(resting (${world.authoritativeX.toFixed(1)},${world.authoritativeY.toFixed(1)}))`
    );
  }
}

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
  source?: LandingZone,
  tolerance = 32
): Promise<void> {
  const SLIDE_BOUND = world.slideBound;
  // A body is supported while any part overlaps the platform. Keep a small margin under the
  // body without forcing the whole body to fit; the browser can slide 40-50 px after release.
  const leftLimit = source ? source.minX - BODY_WIDTH + 4 : Number.NEGATIVE_INFINITY;
  const rightLimit = source ? source.maxX - 4 : Number.POSITIVE_INFINITY;
  const clamp = (value: number): number =>
    Math.min(Math.max(value, leftLimit), Math.max(rightLimit, leftLimit));

  let bestX = world.authoritativeX;
  let bestError = Math.abs(bestX - targetX);
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const before = world.authoritativeX;
    const error = Math.abs(before - targetX);
    if (error <= tolerance) return;
    if (error < bestError) {
      bestError = error;
      bestX = before;
    }

    const dir: RouteDirection = before < targetX ? 1 : -1;
    const slide = Math.min(measuredSlides[dir], SLIDE_BOUND);
    let release = dir === 1 ? targetX - slide : targetX + slide;
    if (source) {
      // Clamp with the worst-case slide, not the measured one: an estimate that is even slightly
      // low leaves the body free to slide off the edge, and a body below the platform can never
      // recover because the jump no longer reaches the ledge.
      if (dir === 1) release = Math.min(release, rightLimit - SLIDE_BOUND);
      else release = Math.max(release, leftLimit + SLIDE_BOUND);
      release = clamp(release);
    }
    // If the compensated release is already behind the body, the body is within one slide of
    // the target. Tap one pixel in the travel direction and let the measured slide finish the
    // crossing instead of oscillating around the target.
    if (dir === 1 ? release <= before + 1 : release >= before - 1) {
      release = before + dir;
    }

    await moveAndMeasure(world, dir, release, source, context);
    const after = world.authoritativeX;
    const crossed =
      dir === 1 ? before <= targetX && after >= targetX : before >= targetX && after <= targetX;
    if (process.env.FIF_ROUTE_LOG === "1") {
      console.log(
        `      standAt ${context} attempt ${attempt}: dir=${dir} target=${targetX.toFixed(1)} release=${release.toFixed(1)} ` +
          `auth=${after.toFixed(1)} pred=${world.predictedX.toFixed(1)} crossed=${crossed}`
      );
    }
    // Walks only need to cross the waypoint (for gems and the next jump); insisting on an exact
    // resting x fights the quantised keyboard-to-server timing and causes far larger oscillations.
    if (crossed || Math.abs(after - targetX) <= tolerance) return;
  }
  if (bestError <= tolerance * 2) return;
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
    await standAt(world, segment.trigger + triggerOffset, `${context} takeoff`, segment.source, 16);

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
  const context = `exit ${target.toFixed(1)}`;
  const bound = world.slideBound;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const slide = Math.min(measuredSlides[1], bound);
    let release = target - slide;
    if (world.authoritativeX >= release) {
      // Stage left with enough room for the leftward slide, then approach from the left again.
      const backTo = Math.min(world.authoritativeX - 1, release - 40 + bound);
      await moveAndMeasure(world, -1, backTo, undefined, context);
      release = target - Math.min(measuredSlides[1], bound);
    }
    await moveAndMeasure(world, 1, release, undefined, context);
    if (process.env.FIF_ROUTE_LOG === "1") {
      console.log(
        `      standOnExit attempt ${attempt}: target=${target.toFixed(1)} release=${release.toFixed(1)} ` +
          `auth=${world.authoritativeX.toFixed(1)} hold=${world.exitHoldTicks}`
      );
    }
    if (await world.waitForExitHold()) return;
  }
  throw new Error(
    `could not stand on exit at ${target.toFixed(1)} ` +
      `(resting (${world.authoritativeX.toFixed(1)},${world.authoritativeY.toFixed(1)}), hold=${world.exitHoldTicks})`
  );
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
