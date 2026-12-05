/**
 * Offline replica of the browser control loop for the three-level full run.
 *
 * The browser driver never sees the authoritative state in real time: it thresholds on the
 * *predicted* position the client renders, while the server applies the input a tick or two
 * later. Reproducing that split offline is what makes the route data trustworthy - the
 * previous offline model diverged from the browser by ~40 px and could not predict its
 * failures.
 *
 * This module wires the real pieces together:
 *
 *   - the real server world (`server/src/game/world.ts`) for authoritative physics, gems,
 *     hazards, checkpoints and the exit hold;
 *   - the real client prediction controller (`client/src/net/prediction.ts`) for the
 *     position the browser renders;
 *   - the real client input sender (`client/src/input/sender.ts`) for the change detection,
 *     the 30 Hz send rate and the jump press ids;
 *   - a modelled transport that delays inputs and snapshots by a configurable number of
 *     ticks.
 *
 * The route policy (`tests/e2e/fixtures/route-policy.ts`) drives it, so the offline verifier
 * and the browser make exactly the same decisions.
 */

import {
  getLevel,
  StaticColliderGrid,
  toFixedPoint,
  type Element,
  type GameSnapshot,
  type PlayerInput,
  type ValidatedLevel
} from "@forest-ice-fire/shared";
import { AuthoritativeWorld } from "../server/src/game/world.js";
import { PredictionController } from "../client/src/net/prediction.js";
import { createInputSender } from "../client/src/input/sender.js";
import type {
  LandingZone,
  RouteControlKey,
  RouteDirection,
  RouteWorld
} from "./e2e/fixtures/route-policy.js";

const BODY_WIDTH = 22;
const BODY_HEIGHT = 30;

export const TICK_MS = 1000 / 60;
/** The server broadcasts a snapshot every third tick (20 Hz). */
export const SNAPSHOT_INTERVAL_TICKS = 3;

/** Transport options for the simulated client/server link. */
export interface TransportOptions {
  /** Ticks an input frame takes to reach the server. */
  readonly inputDelayTicks: number;
  /** Ticks a snapshot takes to reach the client. */
  readonly snapshotDelayTicks: number;
  /**
   * Whether the server tick runs before or after the client frame within one step.
   *
   * The browser runs the client loop and the server loop on two independent timers, so the
   * server tick that applies a freshly received input lands somewhere inside the client's
   * next frame. Both orderings have to produce a successful run.
   */
  readonly serverFirst: boolean;
}

/**
 * Loopback defaults.
 *
 * On a local WebSocket the transport itself costs well under a tick, so the dominant delay
 * is the client's 60 Hz sampling of the keyboard plus the server's 60 Hz tick that applies
 * the input. Both are modelled by the real components; only the scheduling order is left as
 * a parameter.
 */
export const LOOPBACK_TRANSPORT: TransportOptions = {
  inputDelayTicks: 1,
  snapshotDelayTicks: 1,
  serverFirst: true
};

/**
 * The transport envelope the routes have to survive.
 *
 * The browser's timings are not exact: the keyboard is sampled at 60 Hz, the server ticks
 * at 60 Hz on its own timer, and the two are not aligned. A route that only works for one
 * exact scheduling order is a flaky route, so the verifier runs every route against the
 * whole envelope.
 */
export const TRANSPORT_ENVELOPE: readonly TransportOptions[] = [
  { inputDelayTicks: 1, snapshotDelayTicks: 1, serverFirst: true },
  { inputDelayTicks: 1, snapshotDelayTicks: 1, serverFirst: false },
  { inputDelayTicks: 2, snapshotDelayTicks: 1, serverFirst: true },
  { inputDelayTicks: 2, snapshotDelayTicks: 2, serverFirst: false },
  { inputDelayTicks: 3, snapshotDelayTicks: 2, serverFirst: true }
];

/**
 * The authoritative world plus the client-side prediction, connected by a delayed transport.
 *
 * One instance drives one element through one level.
 */
export class OfflineSession implements RouteWorld {
  private readonly world: AuthoritativeWorld;
  private readonly prediction: PredictionController;
  private readonly sender: ReturnType<typeof createInputSender>;
  private readonly colliders: StaticColliderGrid;
  private readonly element: Element;
  private readonly playerId: string;
  private readonly localIndex: number;

  private readonly transport: TransportOptions;
  private readonly pendingInputs: { arriveTick: number; input: PlayerInput }[] = [];
  private readonly pendingSnapshots: { arriveTick: number; snapshot: GameSnapshot }[] = [];

  private tickCount = 0;
  /** The physical key state, as `ActionSampler`'s held-key set sees it. */
  private readonly keys: Record<RouteControlKey, boolean> = {
    left: false,
    right: false,
    jump: false
  };
  /** The jump edge the client sampler reports once, exactly like `ActionSampler`. */
  private jumpEdgePending = false;

  constructor(levelId: string, element: Element, transport: TransportOptions = LOOPBACK_TRANSPORT) {
    const validated: ValidatedLevel = getLevel(levelId);
    this.transport = transport;
    this.element = element;
    this.playerId = `${element}-player`;
    this.localIndex = 0;

    const spawn = validated.level.spawns[element];
    const other: Element = element === "fire" ? "ice" : "fire";
    const otherSpawn = validated.level.spawns[other];
    this.world = new AuthoritativeWorld(
      "offline-room",
      validated,
      "offline-run",
      "offline-attempt",
      [
        { playerId: this.playerId, element, position: { x: spawn.x, y: spawn.y } },
        {
          playerId: `${other}-player`,
          element: other,
          position: { x: otherSpawn.x, y: otherSpawn.y }
        }
      ]
    );

    this.colliders = new StaticColliderGrid(
      validated.level.platforms.map((platform) => ({
        kind: platform.oneWay ? "oneWay" : "solid",
        bounds: {
          x: toFixedPoint(platform.x),
          y: toFixedPoint(platform.y),
          width: toFixedPoint(platform.width),
          height: toFixedPoint(platform.height)
        }
      }))
    );

    this.prediction = new PredictionController();
    this.sender = createInputSender({
      roomId: "offline-room",
      playerId: this.playerId,
      emit: (input) => {
        this.pendingInputs.push({ arriveTick: this.tickCount + transport.inputDelayTicks, input });
      },
      now: () => this.tickCount * TICK_MS,
      setInterval: () => 0,
      clearInterval: () => undefined
    });
    this.sender.configure("offline-room", this.playerId);
    // The real client starts the sender as soon as the match is running; the sender only
    // dispatches while it is running.
    this.sender.start(() => this.sender.current);
  }

  /** Start the level (leaves the countdown) and reset the client prediction. */
  start(): void {
    this.world.start();
    while (this.world.phase !== "playing") this.world.tick();
    const snapshot = this.world.snapshot;
    const local = snapshot.players[this.localIndex]!;
    this.prediction.reset(local, this.colliders);
    this.deliverSnapshot(snapshot);
  }

  /** The x the browser renders (predicted position). */
  get predictedX(): number {
    return this.prediction.hiddenState.position.x / 256;
  }

  /** The y the browser renders (predicted body top). */
  get predictedY(): number {
    return this.prediction.hiddenState.position.y / 256;
  }

  /** The x the server owns (authoritative position). */
  get authoritativeX(): number {
    return this.world.snapshot.players[this.localIndex]!.x;
  }

  get authoritativeY(): number {
    return this.world.snapshot.players[this.localIndex]!.y;
  }

  get authoritativeVelocityX(): number {
    return this.world.snapshot.players[this.localIndex]!.vx;
  }

  get grounded(): boolean {
    return this.world.snapshot.players[this.localIndex]!.grounded;
  }

  get alive(): boolean {
    return this.world.snapshot.players[this.localIndex]!.alive;
  }

  get deaths(): number {
    return this.world.snapshot.players[this.localIndex]!.deaths;
  }

  get exitHoldTicks(): number {
    return this.world.snapshot.exitHoldTicks[this.localIndex] ?? 0;
  }

  /**
   * Worst-case post-release slide for the offline transport, in pixels.
   *
   * The release is issued at `tickCount` and arrives after `inputDelayTicks`; measured traces
   * slide ~6 px at the loopback envelope and a few pixels more at the widest one. Deriving it
   * from the transport keeps the edge clamp as tight as the transport allows - the solved hops
   * need that reach, and a browser-sized bound would pull releases so far back that the deeper
   * gem pickups fall short.
   */
  get slideBound(): number {
    const ticks = this.transport.inputDelayTicks + this.transport.snapshotDelayTicks + 1;
    return Math.max(6, Math.ceil(ticks * 4));
  }

  get collectedGemIds(): readonly string[] {
    return this.world.snapshot.collectedGemIds;
  }

  get phase(): string {
    return this.world.phase;
  }

  get levelId(): string {
    return this.world.level.level.id;
  }

  refresh(): Promise<unknown> {
    // The offline session reads the live world on every access, so there is nothing cached.
    return Promise.resolve(undefined);
  }

  press(key: RouteControlKey): Promise<void> {
    if (key === "jump") {
      if (this.keys.jump) return Promise.resolve();
      this.jumpEdgePending = true;
    }
    this.keys[key] = true;
    return Promise.resolve();
  }

  release(key: RouteControlKey): Promise<void> {
    this.keys[key] = false;
    return Promise.resolve();
  }

  /**
   * Advance the whole system by one 60 Hz frame.
   *
   * The order mirrors the browser: the server tick and the client frame are independent
   * timers, so the transport decides which side of the frame boundary the server's tick
   * falls on.
   */
  /**
   * Called after every simulated tick.
   *
   * The route solver uses this to sample state at full resolution: a gem is picked up the
   * moment the body touches it, so measuring the overlap only at segment boundaries would miss
   * every pickup that happens mid-walk and understate the margin.
   */
  onTick: (() => void) | null = null;

  advance(): void {
    if (this.transport.serverFirst) {
      this.serverTick();
      this.clientFrame();
    } else {
      this.clientFrame();
      this.serverTick();
    }
    this.tickCount += 1;
    if (this.onTick) this.onTick();
  }

  private serverTick(): void {
    const arrived = this.pendingInputs.filter((entry) => entry.arriveTick <= this.tickCount);
    this.pendingInputs = this.pendingInputs.filter((entry) => entry.arriveTick > this.tickCount);
    for (const entry of arrived) {
      this.world.acceptInput(this.playerId, entry.input, this.tickCount * TICK_MS);
    }
    this.world.tick();
    if (this.world.phase === "playing" && this.world.serverTick % SNAPSHOT_INTERVAL_TICKS === 0) {
      this.pendingSnapshots.push({
        arriveTick: this.tickCount + this.transport.snapshotDelayTicks,
        snapshot: this.world.snapshot
      });
    }
  }

  private clientFrame(): void {
    const delivered = this.pendingSnapshots.filter((entry) => entry.arriveTick <= this.tickCount);
    this.pendingSnapshots = this.pendingSnapshots.filter(
      (entry) => entry.arriveTick > this.tickCount
    );
    for (const entry of delivered) this.deliverSnapshot(entry.snapshot);

    const action = this.sampleKeys();
    const input = this.sender.dispatch(action, this.tickCount * TICK_MS);
    if (input) this.prediction.queue(action, input.inputSeq);
    this.prediction.step();
  }

  private deliverSnapshot(snapshot: GameSnapshot): void {
    const local = snapshot.players[this.localIndex];
    if (!local) return;
    this.prediction.acknowledge(local.ackInputSeq, local);
  }

  /**
   * Mirror of `ActionSampler.sample()`.
   *
   * The real sampler updates its held-key set inside the `keydown` handler, so `jumpHeld` and
   * `jumpPressed` are always consistent within one sample: the tick that reports the press
   * edge also reports the key as held. Reading `jumpHeld` from a lagged copy instead makes the
   * first jump tick look like a released jump, which halves the launch speed through the
   * jump-cut multiplier and makes the character rise ~22 px instead of ~93 px.
   */
  private sampleKeys(): { axis: -1 | 0 | 1; jumpHeld: boolean; jumpPressed: boolean } {
    const axis: -1 | 0 | 1 = this.keys.left === this.keys.right ? 0 : this.keys.right ? 1 : -1;
    const jumpHeld = this.keys.jump;
    const jumpPressed = this.jumpEdgePending;
    this.jumpEdgePending = false;
    return { axis, jumpHeld, jumpPressed };
  }

  // --- RouteWorld implementation -------------------------------------------------

  async waitForPredictedX(threshold: number, dir: RouteDirection): Promise<void> {
    this.waitForPredictedXSync(threshold, dir);
  }

  async waitForPredictedXOrGrounded(threshold: number, dir: RouteDirection): Promise<void> {
    this.waitForPredictedXOrGroundedSync(threshold, dir);
  }

  async waitForAuthoritativeLanding(zone: LandingZone): Promise<void> {
    this.waitForAuthoritativeLandingSync(zone);
  }

  async waitForAirborne(): Promise<void> {
    this.waitForAirborneSync();
  }

  async waitForRespawn(): Promise<void> {
    this.waitForRespawnSync();
  }

  async waitForRest(): Promise<void> {
    this.waitForRestSync();
  }

  async waitForSynced(): Promise<void> {
    this.waitForSyncedSync();
  }

  async waitForExitHold(): Promise<boolean> {
    return this.waitForExitHoldSync();
  }

  /**
   * The synchronous form of the `waitFor*` helpers.
   *
   * The offline simulation is discrete, so waiting for a condition means advancing ticks
   * until it holds. The synchronous form lets the route solver drive a whole route in one
   * call, which is what makes a full-route evaluation cheap enough to iterate on.
   */
  waitForPredictedXSync(threshold: number, dir: RouteDirection): void {
    for (let tick = 0; tick < 3000; tick += 1) {
      const x = this.predictedX;
      if (dir === 1 ? x >= threshold : x <= threshold) return;
      this.advance();
    }
    throw new Error(`predicted x never reached ${threshold}`);
  }

  waitForPredictedXOrGroundedSync(threshold: number, dir: RouteDirection): void {
    // Only a *landing* counts as the early exit. The character is still standing on the launch
    // platform for the first ticks after the jump press - the press has to travel through the
    // transport before it becomes a takeoff - so an unguarded grounded check would release the
    // direction key before the jump even starts, cutting the hop short by tens of pixels.
    const target = threshold;
    let wasAirborne = false;
    for (let tick = 0; tick < 3000; tick += 1) {
      const x = this.predictedX;
      if (dir === 1 ? x >= target : x <= target) return;
      if (!this.grounded) {
        wasAirborne = true;
      } else if (wasAirborne) {
        return;
      }
      this.advance();
    }
    throw new Error(`predicted x never reached ${threshold}`);
  }

  waitForAuthoritativeLandingSync(zone: LandingZone): void {
    const landY = zone.top - BODY_HEIGHT;
    for (let tick = 0; tick < 600; tick += 1) {
      const view = this.authoritativeView();
      if (
        view.grounded &&
        Math.abs(view.y - landY) < 0.6 &&
        view.x + BODY_WIDTH > zone.minX &&
        view.x < zone.maxX
      ) {
        return;
      }
      this.advance();
    }
    throw new Error(`authoritative landing on ${zone.platform} never happened`);
  }

  /** Wait until the jump press has been applied and the character has left the ground. */
  waitForAirborneSync(): void {
    for (let tick = 0; tick < 120; tick += 1) {
      if (!this.grounded) return;
      this.advance();
    }
    throw new Error("character never left the ground");
  }

  /** Wait until a dead character has respawned. */
  waitForRespawnSync(): void {
    for (let tick = 0; tick < 600; tick += 1) {
      if (this.alive) return;
      this.advance();
    }
    throw new Error("character never respawned");
  }

  waitForRestSync(): void {
    for (let tick = 0; tick < 600; tick += 1) {
      if (this.authoritativeVelocityX === 0) return;
      this.advance();
    }
    throw new Error("authoritative velocity never settled");
  }

  /**
   * Wait until the prediction has caught up with the server.
   *
   * The prediction replays its pending inputs from the last acknowledged snapshot, so it stops
   * where the release was issued while the server slides until the release arrives. Once the
   * acknowledgement passes the release input the two agree, and only then is the predicted
   * position a safe basis for the next threshold.
   */
  waitForSyncedSync(): void {
    for (let tick = 0; tick < 600; tick += 1) {
      if (Math.abs(this.predictedX - this.authoritativeX) <= 2) return;
      this.advance();
    }
    throw new Error("prediction never caught up with the server");
  }

  waitForExitHoldSync(): boolean {
    for (let tick = 0; tick < 600; tick += 1) {
      if (this.exitHoldTicks > 0) return true;
      this.advance();
    }
    return false;
  }

  private authoritativeView(): { x: number; y: number; grounded: boolean } {
    const player = this.world.snapshot.players[this.localIndex]!;
    return { x: player.x, y: player.y, grounded: player.grounded };
  }
}
