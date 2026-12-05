import { expect, type Page } from "@playwright/test";
import {
  BODY_HEIGHT,
  BODY_WIDTH,
  expectOnLandingZone,
  resetRoutePolicyState,
  runDrop,
  runJump,
  standAt,
  standOnExit,
  type LandingZone,
  type RouteControlKey,
  type RouteDirection,
  type RouteWorld
} from "./route-policy";
import type { RouteSegment } from "./full-run-routes";

/**
 * Browser binding for the shared route policy.
 *
 * The policy (`route-policy.ts`) is what decides *when* to press and release keys; this module
 * only supplies the observations and primitives it needs, bound to a real page and real
 * keyboard events. The offline verifier (`tests/verify-routes.test.ts`) binds the same policy
 * to the simulation, so a route that passes there is the same route the browser runs - not a
 * separate model of it.
 *
 * All waiting is condition based. Thresholds are watched inside the page at animation-frame
 * cadence: a CDP round trip per check is tens of milliseconds stale, which at 220 px/s is more
 * than the slack in a takeoff window.
 */

export interface LocalView {
  /** Predicted local render position (60 Hz). */
  x: number;
  y: number;
  /** Authoritative snapshot position (20 Hz). */
  ax: number;
  ay: number;
  vx: number;
  grounded: boolean;
  alive: boolean;
  deaths: number;
  phase: string;
  levelId: string;
  levelAttemptId: string;
  runId: string;
  collectedGemIds: readonly string[];
  /** Authoritative exit hold ticks, indexed like the authoritative player list. */
  exitHoldTicks: readonly number[];
  /** Index of the local player in the authoritative player list. */
  localIndex: number;
}

interface SnapshotPlayerShape {
  playerId: string;
  x: number;
  y: number;
  vx: number;
  grounded: boolean;
  alive: boolean;
  deaths: number;
}

interface SnapshotShape {
  phase: string;
  levelId: string;
  levelAttemptId: string;
  runId: string;
  collectedGemIds: string[];
  exitHoldTicks?: number[];
  players: SnapshotPlayerShape[];
}

interface StoreShape {
  getState(): {
    localPlayerId: string | null;
    snapshot: SnapshotShape | null;
  };
}

interface RenderFrameShape {
  players: { local: boolean; x: number; y: number }[];
}

export async function readLocalView(page: Page): Promise<LocalView | null> {
  return page.evaluate(() => {
    const game = (window as unknown as { game?: { registry: { get(key: string): unknown } } }).game;
    const store = game?.registry.get("store") as StoreShape | undefined;
    const frame = game?.registry.get("renderFrame") as RenderFrameShape | undefined;
    const state = store?.getState();
    const snapshot = state?.snapshot;
    if (!snapshot) return null;
    const authoritative = snapshot.players.find(
      (player) => player.playerId === state?.localPlayerId
    );
    if (!authoritative) return null;
    const predicted = frame?.players.find((player) => player.local);
    const localIndex = snapshot.players.findIndex(
      (player) => player.playerId === state?.localPlayerId
    );
    return {
      x: predicted?.x ?? authoritative.x,
      y: predicted?.y ?? authoritative.y,
      ax: authoritative.x,
      ay: authoritative.y,
      vx: authoritative.vx,
      grounded: authoritative.grounded,
      alive: authoritative.alive,
      deaths: authoritative.deaths,
      phase: snapshot.phase,
      levelId: snapshot.levelId,
      levelAttemptId: snapshot.levelAttemptId,
      runId: snapshot.runId,
      collectedGemIds: snapshot.collectedGemIds,
      exitHoldTicks: snapshot.exitHoldTicks ?? [],
      localIndex
    };
  });
}

async function requireView(page: Page): Promise<LocalView> {
  const view = await readLocalView(page);
  expect(view, "local player view must be readable").not.toBeNull();
  return view!;
}

const KEY_CODES: Record<RouteControlKey, string> = {
  left: "KeyA",
  right: "KeyD",
  jump: "Space"
};

/**
 * Watch the predicted render x inside the page at animation-frame cadence, then return.
 *
 * `orGrounded` mirrors the offline policy: a jump can be stopped short of its release
 * threshold by the target platform's side wall, so the release must also fire once the body
 * has left the ground and come back down.
 */
async function waitForPredictedX(
  page: Page,
  threshold: number,
  dir: RouteDirection,
  orGrounded: boolean
): Promise<void> {
  await page.waitForFunction(
    (args: { threshold: number; direction: number; orGrounded: boolean }) => {
      const game = (window as unknown as { game?: { registry: { get(key: string): unknown } } })
        .game;
      const store = game?.registry.get("store") as StoreShape | undefined;
      const frame = game?.registry.get("renderFrame") as
        { players: { local: boolean; x: number }[] } | undefined;
      const local = frame?.players.find((player) => player.local);
      if (!local) return false;
      const crossed = args.direction === 1 ? local.x >= args.threshold : local.x <= args.threshold;
      if (crossed) return true;
      if (!args.orGrounded) return false;
      // Only a landing counts as the early exit: the character stands on the launch platform
      // for the first ticks after the press, before the input reaches the server.
      const state = store?.getState();
      const snapshot = state?.snapshot;
      const authoritative = snapshot?.players.find(
        (player) => player.playerId === state?.localPlayerId
      );
      if (!authoritative) return false;
      const window_ = window as unknown as { __fifWasAirborne?: boolean };
      if (!authoritative.grounded) {
        window_.__fifWasAirborne = true;
        return false;
      }
      return window_.__fifWasAirborne === true;
    },
    { threshold, direction: dir, orGrounded },
    { polling: "raf", timeout: 25_000 }
  );
}

/**
 * The browser implementation of `RouteWorld`.
 *
 * Every wait is a condition, never a duration: the route data is expressed in positions
 * precisely so frame-rate drift and network latency move the trigger a few pixels rather than
 * breaking it.
 */
class BrowserRouteWorld implements RouteWorld {
  constructor(private readonly page: Page) {}

  private view: LocalView | null = null;

  get authoritativeX(): number {
    return this.view?.ax ?? 0;
  }

  get predictedX(): number {
    return this.view?.x ?? 0;
  }

  get authoritativeY(): number {
    return this.view?.ay ?? 0;
  }

  get grounded(): boolean {
    return this.view?.grounded ?? false;
  }

  get alive(): boolean {
    return this.view?.alive ?? true;
  }

  get deaths(): number {
    return this.view?.deaths ?? 0;
  }

  get exitHoldTicks(): number {
    if (!this.view) return 0;
    return this.view.exitHoldTicks[this.view.localIndex] ?? 0;
  }

  /**
   * A browser release travels through Playwright, the page's input sampler, the 30 Hz sender,
   * the socket and the server tick before it is applied, plus animation-frame quantisation.
   * Measured runs slide 42-47 px, so the policy keeps every release at least this far from a
   * platform edge.
   */
  readonly slideBound = 64;

  async refresh(): Promise<LocalView> {
    this.view = await requireView(this.page);
    return this.view;
  }

  async press(key: RouteControlKey): Promise<void> {
    await this.page.keyboard.down(KEY_CODES[key]);
  }

  async release(key: RouteControlKey): Promise<void> {
    await this.page.keyboard.up(KEY_CODES[key]);
  }

  async waitForPredictedX(threshold: number, dir: RouteDirection): Promise<void> {
    await waitForPredictedX(this.page, threshold, dir, false);
  }

  async waitForPredictedXOrGrounded(threshold: number, dir: RouteDirection): Promise<void> {
    // The airborne latch has to start clear for every jump: leaving it set from the previous
    // jump makes this wait return on its first check, which releases the direction key before
    // the character has even left the ground.
    await this.page.evaluate(() => {
      (window as unknown as { __fifWasAirborne?: boolean }).__fifWasAirborne = false;
    });
    await waitForPredictedX(this.page, threshold, dir, true);
  }

  /**
   * Wait until the character rests on `zone`, or reject if it does not within the budget.
   *
   * Rejecting (rather than throwing a Playwright assertion error) is what lets the closed-loop
   * jump treat a miss as a recoverable outcome and correct its release point.
   */
  async waitForAuthoritativeLanding(zone: LandingZone): Promise<void> {
    const landY = zone.top - BODY_HEIGHT;
    try {
      await expect
        .poll(
          async () => {
            const view = await readLocalView(this.page);
            // Keep the cached view current: the policy asserts on the world's fields immediately
            // after this wait, so a stale view would report the pre-jump position.
            if (view) this.view = view;
            if (!view) return false;
            return (
              view.grounded &&
              Math.abs(view.ay - landY) < 0.6 &&
              view.ax + BODY_WIDTH > zone.minX &&
              view.ax < zone.maxX
            );
          },
          { timeout: 8_000, intervals: [25], message: `expected landing on ${zone.platform}` }
        )
        .toBe(true);
    } catch {
      throw new Error(`did not land on ${zone.platform}`);
    }
  }

  async waitForAirborne(): Promise<void> {
    await expect
      .poll(async () => (await readLocalView(this.page))?.grounded ?? true, {
        timeout: 4_000,
        intervals: [16]
      })
      .toBe(false);
  }

  async waitForRespawn(): Promise<void> {
    await expect
      .poll(async () => (await readLocalView(this.page))?.alive ?? false, {
        timeout: 8_000,
        intervals: [50]
      })
      .toBe(true);
  }

  async waitForRest(): Promise<void> {
    await expect
      .poll(
        async () => {
          const view = await readLocalView(this.page);
          if (view) this.view = view;
          return view?.vx ?? Number.NaN;
        },
        { timeout: 4_000, intervals: [25] }
      )
      .toBe(0);
  }

  /**
   * Wait until the prediction has caught up with the server.
   *
   * The predicted position is where every threshold is measured, but the prediction stops at the
   * release point while the server slides past it until the release arrives. Comparing the two
   * directly is the cheapest exact test that the next threshold will be measured against the
   * settled body: once the acknowledgement has caught up, the prediction replays the same
   * release and stops on the same pixel.
   */
  async waitForSynced(): Promise<void> {
    await expect
      .poll(
        async () => {
          const view = await readLocalView(this.page);
          if (view) this.view = view;
          if (!view) return Number.NaN;
          return Math.abs(view.x - view.ax);
        },
        { timeout: 4_000, intervals: [25] }
      )
      .toBeLessThanOrEqual(2);
  }

  async waitForExitHold(): Promise<boolean> {
    try {
      await expect
        .poll(
          async () => {
            const view = await readLocalView(this.page);
            return (view?.exitHoldTicks[view.localIndex] ?? 0) > 0;
          },
          { timeout: 1_200, intervals: [50] }
        )
        .toBe(true);
      return true;
    } catch {
      return false;
    }
  }
}

/** Drive one player's whole level route with real keyboard input only. */
export async function driveRoute(
  page: Page,
  segments: readonly RouteSegment[],
  label: string
): Promise<void> {
  resetRoutePolicyState();
  const world = new BrowserRouteWorld(page);
  // Reset the page-side airborne latch before every run.
  await page.evaluate(() => {
    (window as unknown as { __fifWasAirborne?: boolean }).__fifWasAirborne = false;
  });
  await world.refresh();

  for (const [index, segment] of segments.entries()) {
    const context = `${label} segment ${index} (${segment.kind})`;
    if (process.env.FIF_ROUTE_LOG === "1") console.log(`${context} start`);
    if (segment.kind === "walk") {
      // The final walk of every route is the exit stance: close the loop on the authoritative
      // exit hold instead of the open-loop predicted threshold, because the exit rect is only
      // 48 px wide and a few pixels of slide would miss it.
      const isFinal = index === segments.length - 1;
      if (isFinal) {
        await standOnExit(world, segment.target, segment.dir);
      } else {
        await standAt(world, segment.target, context, segment.landing, segment.gemId ? 8 : 24);
      }
    } else if (segment.kind === "jump") {
      // The launch platform is the previous segment's landing, so the line-up walk stays on it.
      await runJump(world, { ...segment, source: segments[index - 1]?.landing }, context);
    } else {
      await runDrop(world, segment, context);
    }
    const view = await world.refresh();
    if (process.env.FIF_ROUTE_LOG === "1") {
      console.log(
        `${context} -> pred=${view.x.toFixed(1)} auth=(${view.ax.toFixed(1)},${view.ay.toFixed(1)}) g=${view.grounded} alive=${view.alive} deaths=${view.deaths}`
      );
    }
    expect(view.alive, `${context}: player must stay alive`).toBe(true);
    expect(view.deaths, `${context}: player must not die`).toBe(0);
    // `runJump` and `runDrop` already assert the landing themselves; only the plain walks need
    // the stance check here, and they are asserted against the platform they end on.
    // The last walk is the exit stance: `standOnExit` already closed the loop on the
    // authoritative exit hold, which is a stronger check than the resting platform.
    if (segment.kind === "walk" && index !== segments.length - 1) {
      expectOnLandingZone(world, segment.landing, context);
    }
  }
}

/** Wait until the authoritative snapshot is playing the given level; returns the local view. */
export async function waitForLevelPlaying(
  page: Page,
  levelId: string,
  timeout: number
): Promise<LocalView> {
  await expect
    .poll(
      async () => {
        const view = await readLocalView(page);
        return view && view.phase === "playing" && view.levelId === levelId
          ? view.levelAttemptId
          : null;
      },
      { timeout, intervals: [100], message: `expected to be playing ${levelId}` }
    )
    .not.toBeNull();
  return requireView(page);
}
