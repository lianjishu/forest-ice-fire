import {
  CHARACTER_BODY_HEIGHT,
  CHARACTER_BODY_WIDTH,
  FIXED_POINT_SCALE,
  PROTOCOL_VERSION,
  TICK_RATE_HZ,
  StaticColliderGrid,
  aabbOverlap,
  createCharacterState,
  createFixedRect,
  fromFixedPoint,
  hasAllElementGems,
  stepCharacter,
  toFixedPoint,
  type Element,
  type GameEvent,
  type GameFullState,
  type GameSnapshot,
  type Level,
  type PlayerInput,
  type RoomPhase,
  type StaticCollider,
  type ValidatedLevel
} from "@forest-ice-fire/shared";

export interface WorldPlayerOptions {
  playerId: string;
  element: Element;
  position: { x: number; y: number };
  /** Last input sequence the client has been acknowledged for; continues across level attempts. */
  ackInputSeq?: number;
}

const COUNTDOWN_TICKS = 180;
const RESPAWN_TICKS = 60;
const INVULNERABILITY_TICKS = 60;
const EXIT_HOLD_TICKS = 60;
const GEM_SIZE = 12;
const EXIT_INTERACTION_WIDTH = 40;
const EXIT_INTERACTION_HEIGHT = 50;

interface WorldPlayer {
  readonly playerId: string;
  readonly element: Element;
  readonly spawn: { x: number; y: number };
  character: ReturnType<typeof createCharacterState>;
  latestInput: PlayerInput | null;
  latestJumpPressId: number;
  consumedJumpPressId: number;
  ackInputSeq: number;
  facing: -1 | 1;
  alive: boolean;
  deaths: number;
  invulnerableTicks: number;
  respawnTicks: number;
  checkpointId: string | null;
  exitArmed: boolean;
}

interface WorldRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

type GameEventPayload = GameEvent extends infer Event
  ? Event extends GameEvent
    ? Omit<
        Event,
        "protocolVersion" | "roomId" | "runId" | "levelAttemptId" | "eventSeq" | "serverTick"
      >
    : never
  : never;

function pixelRect(rect: WorldRect): ReturnType<typeof createFixedRect> {
  return createFixedRect(
    toFixedPoint(rect.x),
    toFixedPoint(rect.y),
    toFixedPoint(rect.width),
    toFixedPoint(rect.height)
  );
}

function interactionRect(rect: WorldRect): ReturnType<typeof createFixedRect> {
  return pixelRect({
    x: rect.x + rect.width / 2 - EXIT_INTERACTION_WIDTH / 2,
    y: rect.y + rect.height / 2 - EXIT_INTERACTION_HEIGHT / 2,
    width: EXIT_INTERACTION_WIDTH,
    height: EXIT_INTERACTION_HEIGHT
  });
}

function isFatalHazard(element: Element, kind: Level["hazards"][number]["kind"]): boolean {
  return !((element === "fire" && kind === "lava") || (element === "ice" && kind === "water"));
}

/**
 * Deterministic, server-authoritative simulation for one two-player level attempt.
 * The room owns match flow events; this class only queues gameplay events.
 */
export class AuthoritativeWorld {
  readonly roomId: string;

  private readonly runId: string;
  private currentLevelAttemptId: string;
  private readonly validatedLevel: ValidatedLevel;
  private readonly levelHash: string;
  private readonly colliderGrid: StaticColliderGrid;
  private readonly hazards: readonly {
    bounds: ReturnType<typeof createFixedRect>;
    kind: Level["hazards"][number]["kind"];
  }[];
  private readonly gems: readonly {
    id: string;
    element: Element;
    bounds: ReturnType<typeof createFixedRect>;
  }[];
  private readonly checkpoints: readonly {
    id: string;
    element: Element;
    bounds: ReturnType<typeof createFixedRect>;
  }[];
  private readonly exits: ReadonlyMap<Element, ReturnType<typeof interactionRect>>;
  private players: WorldPlayer[];
  private collectedGemIds = new Set<string>();
  private activatedCheckpointIds = new Set<string>();
  private exitHoldTicks: [number, number] = [0, 0];
  private pendingEvents: GameEvent[] = [];
  private currentPhase: RoomPhase = "countdown";
  private currentServerTick = 0;
  private currentElapsedTicks = 0;
  private currentLastEventSeq = 0;
  private countdownTicksRemaining = 0;
  private pausedByPlayerId: string | null = null;
  private disposed = false;

  constructor(
    roomId: string,
    level: ValidatedLevel,
    runId: string,
    levelAttemptId: string,
    players: readonly WorldPlayerOptions[]
  ) {
    if (players.length !== 2) {
      throw new Error("An authoritative world requires exactly two players");
    }
    const elements = new Set(players.map((player) => player.element));
    const playerIds = new Set(players.map((player) => player.playerId));
    if (elements.size !== 2 || playerIds.size !== 2) {
      throw new Error("Players must have distinct ids and one of each element");
    }

    this.roomId = roomId;
    this.runId = runId;
    this.currentLevelAttemptId = levelAttemptId;
    this.validatedLevel = level;
    this.levelHash = level.hash;

    const colliders: StaticCollider[] = level.level.platforms.map((platform) => ({
      kind: platform.oneWay ? "oneWay" : "solid",
      bounds: pixelRect(platform)
    }));
    this.colliderGrid = new StaticColliderGrid(colliders);
    this.hazards = level.level.hazards.map((hazard) => ({
      kind: hazard.kind,
      bounds: pixelRect(hazard)
    }));
    this.gems = level.level.gems.map((gem) => ({
      id: gem.id,
      element: gem.element,
      bounds: pixelRect({ ...gem, width: GEM_SIZE, height: GEM_SIZE })
    }));
    this.checkpoints = level.level.checkpoints.map((checkpoint) => ({
      id: checkpoint.id,
      element: checkpoint.element,
      bounds: pixelRect(checkpoint)
    }));
    this.exits = new Map(
      level.level.exits.map((exit) => [exit.element, interactionRect(exit)] as const)
    );
    this.players = players.map((player) => ({
      playerId: player.playerId,
      element: player.element,
      spawn: { ...player.position },
      character: createCharacterState({
        x: toFixedPoint(player.position.x),
        y: toFixedPoint(player.position.y)
      }),
      latestInput: null,
      latestJumpPressId: 0,
      consumedJumpPressId: 0,
      // 客户端 inputSeq 在 connectionEpoch 内单调递增，换关不归零：
      // ack 必须延续客户端已确认的序号，否则预测历史裁剪会错配。
      ackInputSeq: player.ackInputSeq ?? 0,
      facing: 1,
      alive: true,
      deaths: 0,
      invulnerableTicks: 0,
      respawnTicks: 0,
      checkpointId: null,
      exitArmed: false
    }));
  }

  get level(): ValidatedLevel {
    return this.validatedLevel;
  }

  get phase(): RoomPhase {
    return this.currentPhase;
  }

  get serverTick(): number {
    return this.currentServerTick;
  }

  get lastEventSeq(): number {
    return this.currentLastEventSeq;
  }

  get elapsedTicks(): number {
    return this.currentElapsedTicks;
  }

  get snapshot(): GameSnapshot {
    return {
      protocolVersion: PROTOCOL_VERSION,
      roomId: this.roomId,
      runId: this.runId,
      levelAttemptId: this.currentLevelAttemptId,
      levelId: this.validatedLevel.level.id,
      levelHash: this.levelHash,
      serverTick: this.currentServerTick,
      phase: this.currentPhase,
      countdownTicks: this.countdownTicksRemaining,
      players: this.players.map((player) => ({
        playerId: player.playerId,
        x: fromFixedPoint(player.character.position.x),
        y: fromFixedPoint(player.character.position.y),
        vx: (player.character.velocity.x * TICK_RATE_HZ) / FIXED_POINT_SCALE,
        vy: (player.character.velocity.y * TICK_RATE_HZ) / FIXED_POINT_SCALE,
        facing: player.facing,
        grounded: player.character.grounded,
        alive: player.alive,
        deaths: player.deaths,
        invulnerableTicks: player.invulnerableTicks,
        ackInputSeq: player.ackInputSeq,
        connectionEpoch: 0
      })),
      collectedGemIds: [...this.collectedGemIds],
      activatedCheckpointIds: [...this.activatedCheckpointIds],
      exitHoldTicks: [...this.exitHoldTicks],
      lastEventSeq: this.currentLastEventSeq,
      pausedByPlayerId: this.pausedByPlayerId
    };
  }

  fullState(reason: GameFullState["reason"]): GameFullState {
    return { ...this.snapshot, reason };
  }

  start(_nowMs?: number): void {
    this.assertActive();
    this.currentPhase = "countdown";
    this.countdownTicksRemaining = COUNTDOWN_TICKS;
  }

  setPaused(paused: boolean, playerId: string): boolean {
    if (!this.players.some((player) => player.playerId === playerId)) return false;
    if (paused) {
      if (this.currentPhase !== "playing") return false;
      this.currentPhase = "paused";
      this.pausedByPlayerId = playerId;
    } else {
      if (this.currentPhase !== "paused") return false;
      this.currentPhase = "playing";
      this.pausedByPlayerId = null;
    }
    return true;
  }

  acceptInput(playerId: string, input: PlayerInput, _nowMs: number): void {
    this.assertActive();
    const player = this.players.find((candidate) => candidate.playerId === playerId);
    if (!player) throw new Error(`Unknown player: ${playerId}`);
    player.latestInput = input;
    player.ackInputSeq = input.inputSeq;
    player.latestJumpPressId = Math.max(player.latestJumpPressId, input.jumpPressId);
    if (input.axis === -1) player.facing = -1;
    else if (input.axis === 1) player.facing = 1;
  }

  /** Clear transport-scoped input state after a new connection epoch is established. */
  resetInput(playerId: string): void {
    this.assertActive();
    const player = this.players.find((candidate) => candidate.playerId === playerId);
    if (!player) throw new Error(`Unknown player: ${playerId}`);
    player.latestInput = null;
    player.ackInputSeq = 0;
  }

  tick(): void {
    this.assertActive();
    if (this.currentPhase === "paused" || this.currentPhase === "level-cleared") return;

    this.currentServerTick += 1;
    if (this.currentPhase === "countdown") {
      this.countdownTicksRemaining -= 1;
      if (this.countdownTicksRemaining === 0) this.currentPhase = "playing";
      return;
    }
    if (this.currentPhase !== "playing") return;

    this.currentElapsedTicks += 1;
    for (const player of this.players) {
      if (player.invulnerableTicks > 0) player.invulnerableTicks -= 1;
      if (!player.alive) {
        player.respawnTicks -= 1;
        if (player.respawnTicks === 0) this.respawn(player);
        continue;
      }
      this.stepPlayer(player);
    }
    this.updateExitHolds();
  }

  restart(levelAttemptId: string): void {
    this.assertActive();
    this.currentLevelAttemptId = levelAttemptId;
    this.currentServerTick = 0;
    this.currentElapsedTicks = 0;
    this.countdownTicksRemaining = 0;
    this.pausedByPlayerId = null;
    this.collectedGemIds.clear();
    this.activatedCheckpointIds.clear();
    this.exitHoldTicks = [0, 0];
    this.players = this.players.map((player) => ({
      ...player,
      character: createCharacterState({
        x: toFixedPoint(player.spawn.x),
        y: toFixedPoint(player.spawn.y)
      }),
      latestInput: null,
      latestJumpPressId: 0,
      consumedJumpPressId: 0,
      // 重开当前关同样不归零 inputSeq：客户端在 connectionEpoch 内单调递增。
      ackInputSeq: player.ackInputSeq,
      facing: 1,
      alive: true,
      deaths: 0,
      invulnerableTicks: 0,
      respawnTicks: 0,
      checkpointId: null,
      exitArmed: false
    }));
    this.start();
  }

  drainEvents(): GameEvent[] {
    const events = this.pendingEvents;
    this.pendingEvents = [];
    return events;
  }

  dispose(): void {
    this.disposed = true;
    this.pendingEvents = [];
  }

  private assertActive(): void {
    if (this.disposed) throw new Error("World has been disposed");
  }

  private stepPlayer(player: WorldPlayer): void {
    const input = player.latestInput;
    const jumpPressed = input !== null && player.latestJumpPressId > player.consumedJumpPressId;
    player.character = stepCharacter(
      player.character,
      {
        horizontal: input?.axis === -1 ? -1 : input?.axis === 1 ? 1 : 0,
        jumpPressed,
        jumpHeld: input?.jumpHeld ?? false
      },
      this.colliderGrid
    );
    if (jumpPressed) player.consumedJumpPressId = player.latestJumpPressId;

    const body = this.playerBody(player);
    const fatalHazard = this.hazards.find(
      (hazard) => isFatalHazard(player.element, hazard.kind) && aabbOverlap(body, hazard.bounds)
    );
    if (player.invulnerableTicks === 0) {
      if (fatalHazard) {
        this.kill(player, "hazard");
        return;
      }
      if (body.y > toFixedPoint(this.validatedLevel.level.worldHeight + 128)) {
        this.kill(player, "fall");
        return;
      }
    }

    for (const gem of this.gems) {
      if (
        gem.element === player.element &&
        !this.collectedGemIds.has(gem.id) &&
        aabbOverlap(body, gem.bounds)
      ) {
        this.collectedGemIds.add(gem.id);
        this.exitHoldTicks = [0, 0];
        this.emit({ kind: "gem-collected", playerId: player.playerId, gemId: gem.id });
      }
    }

    for (const checkpoint of this.checkpoints) {
      if (
        checkpoint.element === player.element &&
        !this.activatedCheckpointIds.has(checkpoint.id) &&
        aabbOverlap(body, checkpoint.bounds)
      ) {
        this.activatedCheckpointIds.add(checkpoint.id);
        player.checkpointId = checkpoint.id;
        this.emit({
          kind: "checkpoint-activated",
          playerId: player.playerId,
          checkpointId: checkpoint.id
        });
      }
    }
  }

  private updateExitHolds(): void {
    let bothHeld = true;
    for (let index = 0; index < this.players.length; index += 1) {
      const player = this.players[index];
      if (!player) continue;
      const exit = this.exits.get(player.element);
      const standingOnExit =
        player.alive && exit !== undefined && aabbOverlap(this.playerBody(player), exit);
      const held =
        standingOnExit &&
        hasAllElementGems(this.validatedLevel.level, player.element, this.collectedGemIds);
      if (standingOnExit !== player.exitArmed) {
        player.exitArmed = standingOnExit;
        this.emit({
          kind: standingOnExit ? "exit-armed" : "exit-disarmed",
          playerId: player.playerId
        });
      }
      if (held) {
        this.exitHoldTicks[index] = Math.min(EXIT_HOLD_TICKS, (this.exitHoldTicks[index] ?? 0) + 1);
      } else {
        this.exitHoldTicks[index] = 0;
        bothHeld = false;
      }
    }
    if (bothHeld && this.exitHoldTicks.every((ticks) => ticks >= EXIT_HOLD_TICKS)) {
      this.currentPhase = "level-cleared";
    }
  }

  private kill(player: WorldPlayer, cause: "hazard" | "fall"): void {
    player.alive = false;
    player.deaths += 1;
    player.respawnTicks = RESPAWN_TICKS;
    player.character = {
      ...player.character,
      velocity: { x: 0, y: 0 },
      grounded: false,
      coyoteTicksRemaining: 0,
      jumpBufferTicksRemaining: 0
    };
    this.emit({ kind: "player-died", playerId: player.playerId, cause });
  }

  private respawn(player: WorldPlayer): void {
    const checkpoint = this.checkpoints.find(
      (candidate) => candidate.id === player.checkpointId && candidate.element === player.element
    );
    player.character = createCharacterState(
      checkpoint?.bounds ?? {
        x: toFixedPoint(player.spawn.x),
        y: toFixedPoint(player.spawn.y)
      }
    );
    player.alive = true;
    player.invulnerableTicks = INVULNERABILITY_TICKS;
    player.respawnTicks = 0;
    this.emit({
      kind: "player-respawned",
      playerId: player.playerId,
      checkpointId: checkpoint?.id ?? null
    });
  }

  private playerBody(player: WorldPlayer): ReturnType<typeof createFixedRect> {
    return createFixedRect(
      player.character.position.x,
      player.character.position.y,
      CHARACTER_BODY_WIDTH,
      CHARACTER_BODY_HEIGHT
    );
  }

  private emit(event: GameEventPayload): void {
    this.currentLastEventSeq += 1;
    this.pendingEvents.push({
      ...event,
      protocolVersion: PROTOCOL_VERSION,
      roomId: this.roomId,
      runId: this.runId,
      levelAttemptId: this.currentLevelAttemptId,
      eventSeq: this.currentLastEventSeq,
      serverTick: this.currentServerTick
    });
  }
}
