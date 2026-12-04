import {
  CHARACTER_BODY_HEIGHT,
  CHARACTER_BODY_WIDTH,
  PROTOCOL_VERSION,
  TICK_MS,
  aabbOverlap,
  createFixedRect,
  hasAllElementGems,
  toFixedPoint,
  type Element,
  type GameEvent,
  type GameSnapshot,
  type Level,
  type PlayerInput,
  type ServerEventName,
  type ServerEventPayloads,
  type SnapshotPlayer
} from "@forest-ice-fire/shared";
import {
  RoomError,
  RoomManager,
  type Room,
  type RoomEmitter
} from "../../server/src/rooms/room.js";

/**
 * Deterministic harness for the Phase 6 weak-network / reconnect exit criteria.
 *
 * Everything runs on simulated time: there are no real sockets, timers, or sleeps. The real
 * `Room` class is driven tick by tick, and client inputs are routed through a seeded lossy
 * channel that drops, duplicates, reorders, and delays frames before they reach
 * `Room.acceptInput`.
 */

export class FakeClock {
  private time = 1_000;

  now(): number {
    return this.time;
  }

  advance(ms: number): void {
    this.time += ms;
  }
}

export interface EmittedEvent {
  event: ServerEventName;
  payload: ServerEventPayloads[ServerEventName];
  target: string | undefined;
  atMs: number;
}

export interface NetworkTestContext {
  clock: FakeClock;
  events: EmittedEvent[];
  manager: RoomManager;
  room: Room;
  hostToken: string;
  guestToken: string;
}

export function setupRoom(levels: readonly Level[]): NetworkTestContext {
  const clock = new FakeClock();
  const events: EmittedEvent[] = [];
  const emitter: RoomEmitter = {
    emit(event, payload, target) {
      events.push({
        event,
        payload: payload as ServerEventPayloads[ServerEventName],
        target,
        atMs: clock.now()
      });
    }
  };
  const manager = new RoomManager(emitter, clock, levels);
  const room = manager.create({
    playerId: "host",
    displayName: "Host",
    preferredElement: "fire",
    socketId: "host-socket"
  });
  manager.join({
    roomCode: room.roomCode,
    playerId: "guest",
    displayName: "Guest",
    preferredElement: "ice",
    socketId: "guest-socket"
  });
  return {
    clock,
    events,
    manager,
    room,
    hostToken: room.members.get("host")!.reconnectToken,
    guestToken: room.members.get("guest")!.reconnectToken
  };
}

export function startMatch(room: Room): void {
  room.setReady("host", true);
  room.setReady("guest", true);
  room.startMatch();
}

export function advanceTicks(room: Room, clock: FakeClock, ticks: number): void {
  for (let tick = 0; tick < ticks; tick += 1) {
    clock.advance(TICK_MS);
    room.tick();
  }
}

export function makeInput(
  room: Room,
  playerId: string,
  inputSeq: number,
  overrides: Partial<PlayerInput> = {}
): PlayerInput {
  return {
    protocolVersion: PROTOCOL_VERSION,
    roomId: room.roomId,
    playerId,
    connectionEpoch: 0,
    inputSeq,
    axis: 0,
    jumpHeld: false,
    jumpPressId: 0,
    ...overrides
  };
}

/** Tiny deterministic PRNG (mulberry32); avoids adding a dependency just for tests. */
export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
}

export interface LossyChannelOptions {
  /** Probability an input frame is dropped entirely (0.03 = 3%). */
  dropRate: number;
  /** Probability a delivered frame is duplicated. */
  duplicateRate: number;
  /** Maximum delivery jitter in milliseconds (quantized up to the next 60 Hz tick). */
  maxJitterMs: number;
}

export interface ChannelStats {
  sent: number;
  dropped: number;
  duplicated: number;
  delivered: number;
  maxDelayTicks: number;
}

interface ScheduledDelivery {
  tick: number;
  order: number;
  playerId: string;
  input: PlayerInput;
}

interface Delivery {
  playerId: string;
  input: PlayerInput;
}

/**
 * Seeded lossy input channel. Frames are scheduled on future ticks, so jitter naturally
 * reorders them; drops are permanent and duplicates carry the same `inputSeq`, which the
 * server's `InputSequenceTracker` acknowledges without re-applying.
 */
export class LossyInputChannel {
  private deliveries: ScheduledDelivery[] = [];
  private order = 0;
  private sent = 0;
  private dropped = 0;
  private duplicated = 0;
  private delivered = 0;
  private maxDelayTicks = 0;

  constructor(
    private readonly rng: () => number,
    private readonly options: LossyChannelOptions
  ) {}

  send(tick: number, playerId: string, input: PlayerInput): void {
    this.sent += 1;
    if (this.rng() < this.options.dropRate) {
      this.dropped += 1;
      return;
    }
    this.schedule(tick, playerId, input);
    if (this.rng() < this.options.duplicateRate) {
      this.duplicated += 1;
      this.schedule(tick, playerId, input);
    }
  }

  private schedule(tick: number, playerId: string, input: PlayerInput): void {
    const jitterMs = this.rng() * this.options.maxJitterMs;
    const delayTicks = Math.ceil(jitterMs / TICK_MS);
    this.maxDelayTicks = Math.max(this.maxDelayTicks, delayTicks);
    this.deliveries.push({ tick: tick + delayTicks, order: this.order, playerId, input });
    this.order += 1;
  }

  drain(currentTick: number): Delivery[] {
    const due: ScheduledDelivery[] = [];
    const remaining: ScheduledDelivery[] = [];
    for (const delivery of this.deliveries) {
      if (delivery.tick <= currentTick) due.push(delivery);
      else remaining.push(delivery);
    }
    this.deliveries = remaining;
    due.sort((left, right) => left.tick - right.tick || left.order - right.order);
    this.delivered += due.length;
    return due.map(({ playerId, input }) => ({ playerId, input }));
  }

  stats(): ChannelStats {
    return {
      sent: this.sent,
      dropped: this.dropped,
      duplicated: this.duplicated,
      delivered: this.delivered,
      maxDelayTicks: this.maxDelayTicks
    };
  }
}

export function isFatalHazard(element: Element, kind: Level["hazards"][number]["kind"]): boolean {
  return !((element === "fire" && kind === "lava") || (element === "ice" && kind === "water"));
}

function bodyRect(player: Pick<SnapshotPlayer, "x" | "y">) {
  return createFixedRect(
    toFixedPoint(player.x),
    toFixedPoint(player.y),
    CHARACTER_BODY_WIDTH,
    CHARACTER_BODY_HEIGHT
  );
}

function platformRect(platform: Level["platforms"][number]) {
  return createFixedRect(
    toFixedPoint(platform.x),
    toFixedPoint(platform.y),
    toFixedPoint(platform.width),
    toFixedPoint(platform.height)
  );
}

function hazardRect(hazard: Level["hazards"][number]) {
  return createFixedRect(
    toFixedPoint(hazard.x),
    toFixedPoint(hazard.y),
    toFixedPoint(hazard.width),
    toFixedPoint(hazard.height)
  );
}

/**
 * Checks the three Phase 6 weak-network invariants after every tick:
 *
 *  1. No player body overlaps a solid (non-one-way) platform ("no wall clipping").
 *  2. Every contiguous lethal-hazard contact produces exactly one `player-died` event
 *     ("no duplicate death"). A contact is "active" only while the player is vulnerable, which
 *     mirrors the server's own kill condition (`invulnerableTicks === 0`).
 *  3. Any level clear happens only while both players are alive, standing on their own exit,
 *     with every gem of their element collected ("no false level completion").
 *
 * The checker is bound to one level, so the simulations that use it run a single-level catalog.
 */
export class NetworkInvariants {
  private readonly previousActive = new Map<string, boolean>();
  private readonly episodeStarts = new Map<string, number[]>();
  private readonly deathTicks = new Map<string, number[]>();
  private readonly failures: string[] = [];
  private readonly armedPlayers = new Set<string>();
  clearChecks = 0;
  /** Highest exit hold observed per world player index, for negative completion tests. */
  maxExitHoldTicks: [number, number] = [0, 0];

  constructor(private readonly level: Level) {}

  recordTick(room: Room, tickEvents: readonly EmittedEvent[]): void {
    const world = room.world;
    if (!world) return;
    const snapshot = world.snapshot;
    const elements = new Map(
      room.orderedMembers.map((member) => [member.playerId, member.element] as const)
    );
    for (let index = 0; index < 2; index += 1) {
      this.maxExitHoldTicks[index] = Math.max(
        this.maxExitHoldTicks[index] ?? 0,
        snapshot.exitHoldTicks[index] ?? 0
      );
    }

    for (const player of snapshot.players) {
      const element = elements.get(player.playerId);
      if (!element) continue;
      const body = bodyRect(player);

      for (const platform of this.level.platforms) {
        if (platform.oneWay) continue;
        if (aabbOverlap(body, platformRect(platform))) {
          this.failures.push(
            `tick ${snapshot.serverTick}: ${player.playerId} clips solid platform ` +
              `${platform.id} at (${player.x.toFixed(2)}, ${player.y.toFixed(2)})`
          );
        }
      }

      const fatalContact = this.level.hazards.some(
        (hazard) => isFatalHazard(element, hazard.kind) && aabbOverlap(body, hazardRect(hazard))
      );
      const active = fatalContact && player.invulnerableTicks === 0;
      if (active && !(this.previousActive.get(player.playerId) ?? false)) {
        this.listFor(this.episodeStarts, player.playerId).push(snapshot.serverTick);
      }
      this.previousActive.set(player.playerId, active);
    }

    for (const emitted of tickEvents) {
      if (emitted.event !== "game:event") continue;
      const event = emitted.payload as GameEvent;
      if (event.kind === "exit-armed") this.armedPlayers.add(event.playerId);
      if (event.kind !== "player-died") continue;
      if (event.cause !== "hazard") {
        this.failures.push(
          `tick ${event.serverTick}: ${event.playerId} died from ${event.cause}, expected hazard`
        );
      }
      this.listFor(this.deathTicks, event.playerId).push(event.serverTick);
    }

    for (const emitted of tickEvents) {
      if (emitted.event !== "match:level-cleared" && emitted.event !== "match:completed") {
        continue;
      }
      this.clearChecks += 1;
      this.checkClear(snapshot, elements, emitted.event);
    }
  }

  private checkClear(
    snapshot: GameSnapshot,
    elements: ReadonlyMap<string, Element>,
    eventName: string
  ): void {
    snapshot.players.forEach((player, index) => {
      const element = elements.get(player.playerId);
      if (!element) return;
      if (!player.alive) {
        this.failures.push(
          `${eventName} at tick ${snapshot.serverTick}: ${player.playerId} is not alive`
        );
      }
      const held = snapshot.exitHoldTicks[index] ?? 0;
      if (held < 60) {
        this.failures.push(
          `${eventName} at tick ${snapshot.serverTick}: ` +
            `${player.playerId} held the exit for ${held}/60 ticks`
        );
      }
      if (!hasAllElementGems(this.level, element, snapshot.collectedGemIds)) {
        this.failures.push(
          `${eventName} at tick ${snapshot.serverTick}: ${player.playerId} is missing gems`
        );
      }
    });
  }

  private listFor(map: Map<string, number[]>, playerId: string): number[] {
    let list = map.get(playerId);
    if (!list) {
      list = [];
      map.set(playerId, list);
    }
    return list;
  }

  getFailures(): readonly string[] {
    return this.failures;
  }

  getEpisodeStarts(playerId: string): readonly number[] {
    return this.episodeStarts.get(playerId) ?? [];
  }

  getDeathTicks(playerId: string): readonly number[] {
    return this.deathTicks.get(playerId) ?? [];
  }

  /** Players observed standing on their own exit at least once (gems are not required). */
  getArmedPlayerIds(): readonly string[] {
    return [...this.armedPlayers];
  }
}

export interface IntentContext {
  tick: number;
  playerId: string;
  element: Element;
  player: SnapshotPlayer | undefined;
  serverTick: number;
  rng: () => number;
}

export interface Intent {
  axis: -1 | 0 | 1;
  jumpPressed: boolean;
}

export interface SimulationOptions {
  levels: readonly Level[];
  seed: number;
  totalTicks: number;
  /** Client input send interval; 2 ticks = the protocol's 30 Hz. */
  frameIntervalTicks: number;
  channel: LossyChannelOptions;
  intent: (context: IntentContext) => Intent;
}

export interface SimulationResult {
  context: NetworkTestContext;
  invariants: NetworkInvariants;
  channelStats: ChannelStats;
  gapErrors: number;
}

function isInputGapError(error: unknown): boolean {
  return error instanceof RoomError && error.code === "INPUT_SEQUENCE_GAP";
}

/**
 * Runs a full match under the lossy channel. Inputs are generated at `frameIntervalTicks`
 * cadence from the supplied policy, routed through the channel, delivered on their scheduled
 * tick, and then the room is ticked once. Invariants are checked after every tick.
 */
export function runLossySimulation(options: SimulationOptions): SimulationResult {
  const context = setupRoom(options.levels);
  const { room, clock, events } = context;
  startMatch(room);

  const invariants = new NetworkInvariants(room.world!.level.level);
  const policyRng = mulberry32(options.seed);
  const channel = new LossyInputChannel(mulberry32(options.seed ^ 0x9e3779b9), options.channel);
  const sequences = new Map<string, number>();
  const jumpPressIds = new Map<string, number>();
  let gapErrors = 0;

  for (let tick = 0; tick < options.totalTicks; tick += 1) {
    clock.advance(TICK_MS);

    if (tick % options.frameIntervalTicks === 0) {
      for (const member of room.orderedMembers) {
        const playerId = member.playerId;
        const player = room.world?.snapshot.players.find(
          (candidate) => candidate.playerId === playerId
        );
        const intent = options.intent({
          tick,
          playerId,
          element: member.element,
          player,
          serverTick: room.world?.serverTick ?? 0,
          rng: policyRng
        });
        const nextSequence = (sequences.get(playerId) ?? 0) + 1;
        sequences.set(playerId, nextSequence);
        if (intent.jumpPressed) {
          jumpPressIds.set(playerId, (jumpPressIds.get(playerId) ?? 0) + 1);
        }
        channel.send(
          tick,
          playerId,
          makeInput(room, playerId, nextSequence, {
            axis: intent.axis,
            jumpHeld: intent.jumpPressed,
            jumpPressId: jumpPressIds.get(playerId) ?? 0
          })
        );
      }
    }

    const before = events.length;
    for (const delivery of channel.drain(tick)) {
      try {
        room.acceptInput(delivery.playerId, delivery.input);
      } catch (error) {
        if (isInputGapError(error)) gapErrors += 1;
        else throw error;
      }
    }
    room.tick();
    invariants.recordTick(room, events.slice(before));
  }

  return { context, invariants, channelStats: channel.stats(), gapErrors };
}

export function countDeaths(events: readonly EmittedEvent[], playerId: string): number {
  return events.filter((emitted) => {
    if (emitted.event !== "game:event") return false;
    const event = emitted.payload as GameEvent;
    return event.kind === "player-died" && event.playerId === playerId;
  }).length;
}
