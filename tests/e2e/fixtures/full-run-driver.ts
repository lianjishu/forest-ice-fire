import { expect, type Page } from "@playwright/test";
import type { JumpSegment, LandingZone, RouteSegment } from "./full-run-routes";

/**
 * Closed-loop keyboard driver for the full-run e2e test. It only reads authoritative /
 * predicted state through the existing `window.game` registry handles and presses real keys;
 * it never injects or mutates game state. All waiting is position/phase-condition based.
 *
 * Jump timing: a grounded jump fires on the very server tick that receives the press, so the
 * takeoff x equals the press x plus the distance travelled through the press->takeoff latency
 * (in-page detection -> CDP keydown -> 60 Hz input sampling -> network -> 60 Hz server tick).
 * Pressing late therefore overshoots the verified takeoff window (fatal: missed platforms),
 * while pressing early is absorbed by the window and the 7-tick jump buffer. Thresholds are
 * watched inside the page at animation-frame cadence (never stale CDP round-trips) and Space
 * is pressed JUMP_PRESS_LEAD_PX before the trigger so the takeoff lands inside the window.
 */

/**
 * Press jump this many pixels before the route trigger to absorb press->takeoff latency.
 * The authoritative takeoff x is trigger - lead + distance travelled through the latency
 * (frame detection + keydown dispatch + 60 Hz input sampling + network + 60 Hz server tick,
 * realistically 2-18 px at 220 px/s). An 8 px lead keeps the takeoff inside every verified
 * window: the smallest distance from a trigger to its takeoffMin is 7 px (forest jump to
 * forest-step-4) and the smallest distance to its takeoffMax is 20 px (forest jump to
 * forest-step-7).
 */
const JUMP_PRESS_LEAD_PX = 8;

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

function directionKey(dir: 1 | -1): "KeyD" | "KeyA" {
  return dir === 1 ? "KeyD" : "KeyA";
}

/** Wait until the authoritative horizontal velocity is zero, then return the settled view. */
async function settle(page: Page): Promise<LocalView> {
  await expect
    .poll(async () => (await readLocalView(page))?.vx ?? Number.NaN, {
      timeout: 4_000,
      intervals: [25]
    })
    .toBe(0);
  return requireView(page);
}

/**
 * Walk until the character comes to rest on `target`.
 *
 * The release threshold is the predicted position, exactly where the route data puts it: the
 * verified jump takeoff windows were measured against these releases, so shifting them would
 * move every later takeoff.
 */
async function walkTo(page: Page, target: number, dir: 1 | -1): Promise<LocalView> {
  const key = directionKey(dir);
  await page.keyboard.down(key);
  await waitForPredictedX(page, target, dir);
  await page.keyboard.up(key);
  return settle(page);
}

/**
 * Stand on the exit until the server confirms that the exit hold is running.
 *
 * The exit interaction rect is only 40 px wide, so the resting place has to land inside it.
 * A released character slides past the predicted release point by the network round trip,
 * because the server keeps applying the held direction until the release arrives, and the
 * client prediction runs ahead of the authoritative position for the same reason. The
 * authoritative exit hold ticks are the criterion, because they only advance while the
 * character actually stands on its own exit.
 *
 * The character is walked onto the exit and the hold is awaited. When a release still misses
 * the exit, the release point is corrected by the measured slide and the approach is repeated.
 */
async function standOnExit(page: Page, target: number, dir: 1 | -1): Promise<LocalView> {
  const key = directionKey(dir);
  let release = target;
  let settled = await requireView(page);
  for (let attempt = 0; attempt < 6; attempt += 1) {
    // Approach the release point from behind it, so the slide lands on the exit.
    await page.keyboard.down(key);
    await waitForPredictedX(page, release, dir);
    await page.keyboard.up(key);
    settled = await settle(page);
    if (await waitForExitHold(page, 1_200)) return settled;
    // Not on the exit: correct the release point by the slide this attempt produced.
    const slide = settled.ax - release;
    if (Math.abs(slide) < 1) return settled;
    release -= slide;
  }
  return settled;
}

/** Wait until the authoritative exit hold ticks start advancing for the local player. */
async function waitForExitHold(page: Page, timeout: number): Promise<boolean> {
  try {
    await expect
      .poll(
        async () => {
          const view = await readLocalView(page);
          return (view?.exitHoldTicks[view.localIndex] ?? 0) > 0;
        },
        { timeout, intervals: [50] }
      )
      .toBe(true);
    return true;
  } catch {
    return false;
  }
}

async function waitForLanding(page: Page, landing: LandingZone): Promise<void> {
  const landY = landing.top - 30;
  await expect
    .poll(
      async () => {
        const view = await readLocalView(page);
        if (!view) return false;
        return (
          view.grounded &&
          Math.abs(view.ay - landY) < 0.6 &&
          view.ax + 22 > landing.minX &&
          view.ax < landing.maxX
        );
      },
      { timeout: 8_000, intervals: [25], message: `expected landing on ${landing.platform}` }
    )
    .toBe(true);
}

function expectOnLandingZone(view: LocalView, landing: LandingZone, context: string): void {
  expect(view.grounded, `${context}: must be grounded on ${landing.platform}`).toBe(true);
  expect(
    Math.abs(view.ay - (landing.top - 30)),
    `${context}: resting y on ${landing.platform}`
  ).toBeLessThan(0.6);
  expect(view.ax + 22, `${context}: body overlap with ${landing.platform}`).toBeGreaterThan(
    landing.minX
  );
  expect(view.ax, `${context}: body overlap with ${landing.platform}`).toBeLessThan(landing.maxX);
}

/**
 * Watch the predicted render x inside the page at animation-frame cadence. A CDP
 * `evaluate` round-trip per check would be tens of milliseconds stale; at 220 px/s that
 * alone moves the character more than the slack in several takeoff windows.
 */
async function waitForPredictedX(page: Page, threshold: number, dir: 1 | -1): Promise<void> {
  await page.waitForFunction(
    (args: { threshold: number; direction: number }) => {
      const game = (window as unknown as { game?: { registry: { get(key: string): unknown } } })
        .game;
      const frame = game?.registry.get("renderFrame") as
        { players: { local: boolean; x: number }[] } | undefined;
      const local = frame?.players.find((player) => player.local);
      if (!local) return false;
      return args.direction === 1 ? local.x >= args.threshold : local.x <= args.threshold;
    },
    { threshold, direction: dir },
    { polling: "raf", timeout: 25_000 }
  );
}

async function runJump(page: Page, segment: JumpSegment, context: string): Promise<void> {
  const key = directionKey(segment.dir);
  // Press Space slightly before the trigger: the press needs one input sample, one network
  // hop and one server tick to become a takeoff, all of which carry the body forward. The
  // verified takeoff windows absorb this early press; a late press would overshoot them.
  const leadThreshold =
    segment.dir === 1 ? segment.trigger - JUMP_PRESS_LEAD_PX : segment.trigger + JUMP_PRESS_LEAD_PX;
  const start = await requireView(page);
  const alreadyPast = segment.dir === 1 ? start.x >= leadThreshold : start.x <= leadThreshold;
  await page.keyboard.down(key);
  if (alreadyPast) {
    // The walk already carried the body past the lead threshold (or a stall delayed us):
    // jumping from the standstill keeps the takeoff at the current x, which every route
    // window still covers. Waiting for a threshold that is already crossed would only add
    // resolve latency while the body runs out of the window.
    await page.keyboard.down("Space");
  } else {
    await waitForPredictedX(page, leadThreshold, segment.dir);
    await page.keyboard.down("Space");
  }
  await waitForLanding(page, segment.landing);
  await page.keyboard.up("Space");
  await page.keyboard.up(key);
  const view = await settle(page);
  expectOnLandingZone(view, segment.landing, context);
}

async function runDrop(
  page: Page,
  segment: Extract<RouteSegment, { kind: "drop" }>,
  context: string
): Promise<void> {
  const key = directionKey(segment.dir);
  await page.keyboard.down(key);
  await waitForPredictedX(page, segment.stopX, segment.dir);
  await page.keyboard.up(key);
  await waitForLanding(page, segment.landing);
  const view = await settle(page);
  expectOnLandingZone(view, segment.landing, context);
}

/** Drive one player's whole level route with real keyboard input only. */
export async function driveRoute(
  page: Page,
  segments: readonly RouteSegment[],
  label: string
): Promise<void> {
  for (const [index, segment] of segments.entries()) {
    const context = `${label} segment ${index} (${segment.kind})`;
    if (segment.kind === "walk") {
      if (segment.final === true) {
        await standOnExit(page, segment.target, segment.dir);
      } else {
        await walkTo(page, segment.target, segment.dir);
      }
    } else if (segment.kind === "jump") {
      await runJump(page, segment, context);
    } else {
      await runDrop(page, segment, context);
    }
    const view = await requireView(page);
    expect(view.alive, `${context}: player must stay alive`).toBe(true);
    expect(view.deaths, `${context}: player must not die`).toBe(0);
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
