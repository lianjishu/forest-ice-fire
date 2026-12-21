import { randomBytes, randomUUID } from "node:crypto";
import {
  InputSequenceTracker,
  LEVELS,
  PROTOCOL_VERSION,
  RECONNECT_COUNTDOWN_MS,
  RECONNECT_GRACE_MS,
  SNAPSHOT_INTERVAL_TICKS,
  TICK_RATE_HZ,
  computeLevelHash,
  defaultCharacterForElement,
  elementForCharacter,
  parseServerEvent,
  validateLevel,
  type Character,
  type Element,
  type GameEvent,
  type GameFullState,
  type GameSnapshot,
  type Level,
  type PlayerInput,
  type RoomPhase,
  type RoomState,
  type ServerEventName,
  type ServerEventPayloads,
  type ValidatedLevel
} from "@forest-ice-fire/shared";
import { AuthoritativeWorld } from "../game/world.js";

const ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const COUNTDOWN_TICKS = 3 * TICK_RATE_HZ;
const LEVEL_TRANSITION_TICKS = 2 * TICK_RATE_HZ;
const RESPAWN_PAUSE_COUNTDOWN_MS = RECONNECT_COUNTDOWN_MS;

function validateLevelCatalog(levels: readonly Level[]): readonly ValidatedLevel[] {
  return levels.map((level) => {
    const issues = validateLevel(level);
    if (issues.length > 0) {
      const details = issues
        .map(
          (issue) => `${issue.code}${issue.objectId ? `[${issue.objectId}]` : ""}: ${issue.message}`
        )
        .join("; ");
      throw new Error(`Invalid level ${level.id}: ${details}`);
    }
    return { level, hash: computeLevelHash(level) };
  });
}

export interface Clock {
  now(): number;
}

export interface RoomEmitter {
  emit<K extends ServerEventName>(
    event: K,
    payload: ServerEventPayloads[K],
    socketId?: string
  ): void;
}

export interface RoomMember {
  playerId: string;
  displayName: string;
  element: Element;
  character: Character;
  ready: boolean;
  connectionState: "connected" | "reconnecting" | "disconnected";
  connectionEpoch: number;
  socketId: string | null;
  reconnectToken: string;
  reconnectDeadlineMs: number | null;
  sequence: InputSequenceTracker;
  pendingInputs: Map<number, PlayerInput>;
  latestInput: PlayerInput | null;
}

export type RoomErrorCode =
  | "ROOM_NOT_FOUND"
  | "ROOM_FULL"
  | "NOT_ROOM_MEMBER"
  | "INVALID_STATE"
  | "ELEMENT_TAKEN"
  | "CHARACTER_TAKEN"
  | "STALE_EPOCH"
  | "INPUT_SEQUENCE_GAP"
  | "RATE_LIMITED";

export class RoomError extends Error {
  constructor(
    readonly code: RoomErrorCode,
    message: string,
    readonly retryable = false
  ) {
    super(message);
    this.name = "RoomError";
  }
}

interface CreateMember {
  playerId: string;
  displayName: string;
  preferredElement: Element;
  preferredCharacter?: Character;
  socketId: string;
  reconnectToken: string;
}

export class Room {
  readonly roomId = randomUUID();
  readonly roomCode: string;
  readonly members = new Map<string, RoomMember>();
  phase: RoomPhase = "waiting";
  revision = 0;
  levelIndex = 0;
  runId: string | null = null;
  world: AuthoritativeWorld | null = null;
  reconnectDeadlineMs: number | null = null;
  private transitionTicks = 0;
  private restartRequests = new Set<string>();
  private recoveryPlayerId: string | null = null;
  private recoveryRequiresResume = false;
  private totalDeaths: [number, number] = [0, 0];
  private totalElapsedTicks = 0;
  private totalCollectedGems: [number, number] = [0, 0];
  private readonly levels: readonly ValidatedLevel[];
  private readonly emitter: RoomEmitter;
  private readonly clock: Clock;

  constructor(
    host: CreateMember,
    emitter: RoomEmitter,
    clock: Clock,
    roomCode: string,
    /** Test-only catalog injection; network room creation always uses LEVELS. */
    levels: readonly Level[] = LEVELS
  ) {
    this.roomCode = roomCode;
    this.emitter = emitter;
    this.clock = clock;
    this.levels = validateLevelCatalog(levels);
    this.members.set(host.playerId, this.createMember(host));
  }

  private createMember(input: CreateMember): RoomMember {
    // 角色=元素：显式选择的角色决定元素，未选择时按元素推导默认角色。
    const character =
      input.preferredCharacter ?? defaultCharacterForElement(input.preferredElement);
    return {
      playerId: input.playerId,
      displayName: input.displayName,
      element: elementForCharacter(character),
      character,
      ready: false,
      connectionState: "connected",
      connectionEpoch: 0,
      socketId: input.socketId,
      reconnectToken: input.reconnectToken,
      reconnectDeadlineMs: null,
      sequence: new InputSequenceTracker(),
      pendingInputs: new Map(),
      latestInput: null
    };
  }

  get orderedMembers(): RoomMember[] {
    return [...this.members.values()];
  }

  get hostPlayerId(): string {
    return this.orderedMembers[0]!.playerId;
  }

  get isActive(): boolean {
    return ["countdown", "playing", "paused", "level-cleared"].includes(this.phase);
  }

  state(): RoomState {
    return parseServerEvent("room:state", {
      protocolVersion: PROTOCOL_VERSION,
      roomId: this.roomId,
      roomCode: this.roomCode,
      revision: this.revision,
      phase: this.phase,
      hostPlayerId: this.hostPlayerId,
      levelId: this.world?.level.level.id ?? null,
      players: this.orderedMembers.map((member) => ({
        playerId: member.playerId,
        displayName: member.displayName,
        element: member.element,
        character: member.character,
        ready: member.ready,
        connectionState: member.connectionState,
        connectionEpoch: member.connectionEpoch
      })),
      reconnectCountdownMs: this.reconnectDeadlineMs
        ? Math.ceil(Math.max(0, this.reconnectDeadlineMs - this.clock.now()))
        : null,
      restartConfirmedPlayerIds: this.orderedMembers
        .map((member) => member.playerId)
        .filter((playerId) => this.restartRequests.has(playerId))
    });
  }

  broadcastState(): void {
    this.revision += 1;
    this.emitter.emit("room:state", this.state(), this.roomId);
  }

  private broadcast<K extends ServerEventName>(event: K, payload: ServerEventPayloads[K]): void {
    this.emitter.emit(event, payload, this.roomId);
  }

  sendCredentials(socketId: string, playerId: string): void {
    const member = this.members.get(playerId);
    if (!member) return;
    this.emitter.emit(
      "room:credentials",
      {
        protocolVersion: PROTOCOL_VERSION,
        roomId: this.roomId,
        playerId: member.playerId,
        connectionEpoch: member.connectionEpoch,
        reconnectToken: member.reconnectToken
      },
      socketId
    );
  }

  addMember(input: CreateMember): void {
    if (this.members.size >= 2) throw new RoomError("ROOM_FULL", "Room already has two players");
    const requestedElement = elementForCharacter(
      input.preferredCharacter ?? defaultCharacterForElement(input.preferredElement)
    );
    const occupied = this.orderedMembers[0]!.element;
    if (requestedElement === occupied) {
      throw new RoomError("ELEMENT_TAKEN", "The other element is already taken");
    }
    this.members.set(input.playerId, this.createMember(input));
    this.broadcastState();
  }

  selectCharacter(playerId: string, character: Character): void {
    const member = this.members.get(playerId);
    if (!member) throw new RoomError("NOT_ROOM_MEMBER", "Player is not in this room");
    if (!["waiting", "ready"].includes(this.phase)) {
      throw new RoomError("INVALID_STATE", "Characters cannot change after the match starts");
    }
    const other = this.orderedMembers.find((candidate) => candidate.playerId !== playerId);
    // 先报 CHARACTER_TAKEN 再报 ELEMENT_TAKEN：同角色必属于同元素，
    // 这样两种错误都可达，调用方能区分"撞角色"与"撞元素"。
    if (other?.character === character) {
      throw new RoomError("CHARACTER_TAKEN", "Character is taken");
    }
    if (other?.element === elementForCharacter(character)) {
      throw new RoomError("ELEMENT_TAKEN", "Element is taken");
    }
    member.character = character;
    member.element = elementForCharacter(character);
    // 变更角色后双方的准备状态都失效，必须重新准备。
    for (const candidate of this.orderedMembers) candidate.ready = false;
    this.updateReadyPhase();
    this.broadcastState();
  }

  selectElement(playerId: string, element: Element): void {
    // 旧事件向后兼容：选元素等价于选该元素的默认角色。
    this.selectCharacter(playerId, defaultCharacterForElement(element));
  }

  setReady(playerId: string, ready: boolean): void {
    const member = this.members.get(playerId);
    if (!member) throw new RoomError("NOT_ROOM_MEMBER", "Player is not in this room");
    if (!["waiting", "ready"].includes(this.phase)) {
      throw new RoomError("INVALID_STATE", "Ready state cannot change now");
    }
    member.ready = ready;
    this.updateReadyPhase();
    this.broadcastState();
  }

  private updateReadyPhase(): void {
    this.phase =
      this.orderedMembers.length === 2 && this.orderedMembers.every((m) => m.ready)
        ? "ready"
        : "waiting";
  }

  private startRun(): void {
    this.runId = randomUUID();
    this.totalDeaths = [0, 0];
    this.totalElapsedTicks = 0;
    this.totalCollectedGems = [0, 0];
    this.levelIndex = 0;
    this.startLevel();
  }

  startMatch(): void {
    if (this.phase !== "ready" || this.members.size !== 2) return;
    this.startRun();
  }

  private retainAttemptStats(includeCollectedGems: boolean): void {
    if (!this.world) return;
    for (const [index, player] of this.world.snapshot.players.entries()) {
      this.totalDeaths[index] = (this.totalDeaths[index] ?? 0) + player.deaths;
    }
    this.totalElapsedTicks += this.world.elapsedTicks;
    if (!includeCollectedGems) return;
    const counts = this.orderedMembers.map(
      (member) =>
        this.world!.snapshot.collectedGemIds.filter((id) =>
          this.world!.level.level.gems.some(
            (gem) => gem.id === id && gem.element === member.element
          )
        ).length
    ) as [number, number];
    this.totalCollectedGems[0] = (this.totalCollectedGems[0] ?? 0) + counts[0];
    this.totalCollectedGems[1] = (this.totalCollectedGems[1] ?? 0) + counts[1];
  }

  private startLevel(retainAttempt = false): void {
    if (retainAttempt) this.retainAttemptStats(false);
    const validated = this.levels[this.levelIndex]!;
    const levelAttemptId = randomUUID();
    const world = new AuthoritativeWorld(
      this.roomId,
      validated,
      this.runId!,
      levelAttemptId,
      this.orderedMembers.map((member) => {
        const spawn = validated.level.spawns[member.element];
        return {
          playerId: member.playerId,
          element: member.element,
          position: { x: spawn.x, y: spawn.y },
          ackInputSeq: member.sequence.lastAppliedSequence
        };
      })
    );
    this.world = world;
    this.world.start();
    this.phase = "countdown";
    this.transitionTicks = 0;
    this.reconnectDeadlineMs = null;
    this.recoveryPlayerId = null;
    this.recoveryRequiresResume = false;
    this.restartRequests.clear();
    for (const member of this.orderedMembers) {
      // inputSeq 在 connectionEpoch 内单调递增，换关不改变 epoch，
      // 因此只丢弃待处理缓冲，不回退已应用序号。
      member.sequence.reset(member.sequence.lastAppliedSequence);
      member.pendingInputs.clear();
      member.latestInput = null;
    }
    this.broadcast("match:started", {
      protocolVersion: PROTOCOL_VERSION,
      roomId: this.roomId,
      runId: this.runId!,
      levelAttemptId,
      levelId: validated.level.id,
      levelHash: validated.hash,
      countdownTicks: COUNTDOWN_TICKS
    });
    this.sendFullState("level-start");
    this.broadcastState();
  }

  acceptInput(playerId: string, input: PlayerInput): void {
    const member = this.members.get(playerId);
    if (!member) throw new RoomError("NOT_ROOM_MEMBER", "Player is not in this room");
    if (input.roomId !== this.roomId) throw new RoomError("NOT_ROOM_MEMBER", "Wrong room");
    if (input.playerId !== playerId || input.connectionEpoch !== member.connectionEpoch) {
      throw new RoomError("STALE_EPOCH", "Stale connection epoch", true);
    }
    // 必须先记账再决定是否应用：inputSeq 在 connectionEpoch 内单调递增，
    // 服务端要为收到的每一帧推进追踪器，否则客户端计数与服务端错位，
    // 后续输入会被判定为乱序而永久缓冲（换关与过渡期尤其明显）。
    const result = member.sequence.accept(input.inputSeq, this.clock.now());
    if (result.disposition === "gap") {
      member.pendingInputs.clear();
      throw new RoomError("INPUT_SEQUENCE_GAP", "Input sequence gap", true);
    }
    if (!this.world || !["playing", "paused", "countdown"].includes(this.phase)) {
      // 结算与过渡期不再驱动世界，但序号已记账，必须与客户端保持连续。
      if (this.phase === "level-cleared" || this.phase === "completed") return;
      throw new RoomError("INVALID_STATE", "Inputs are not accepted in this phase", true);
    }
    if (result.disposition === "buffered" || result.readySequences.length > 0) {
      member.pendingInputs.set(input.inputSeq, input);
    }
    for (const sequence of result.readySequences) {
      const ready = member.pendingInputs.get(sequence);
      if (!ready) continue;
      member.latestInput = ready;
      this.world?.acceptInput(playerId, ready, this.clock.now());
      member.pendingInputs.delete(sequence);
    }
  }

  requestPause(playerId: string): void {
    const member = this.members.get(playerId);
    if (!member || member.connectionState !== "connected") {
      throw new RoomError("NOT_ROOM_MEMBER", "Player is not connected");
    }
    if (!this.world) throw new RoomError("INVALID_STATE", "Match has not started");
    if (this.phase === "playing") {
      this.world.setPaused(true, playerId);
      this.phase = "paused";
      this.broadcast("match:paused", {
        protocolVersion: PROTOCOL_VERSION,
        roomId: this.roomId,
        runId: this.runId!,
        pausedByPlayerId: playerId,
        serverTick: this.world.serverTick
      });
    } else if (this.phase === "paused") {
      this.world.setPaused(false, playerId);
      this.phase = "playing";
      this.reconnectDeadlineMs = null;
      this.recoveryPlayerId = null;
      this.recoveryRequiresResume = false;
      this.broadcast("match:resumed", {
        protocolVersion: PROTOCOL_VERSION,
        roomId: this.roomId,
        runId: this.runId!,
        resumedByPlayerId: playerId,
        serverTick: this.world.serverTick
      });
    } else {
      throw new RoomError("INVALID_STATE", "Match cannot be paused now", true);
    }
    this.broadcastState();
  }

  requestRestart(playerId: string, confirm: boolean): void {
    const member = this.members.get(playerId);
    if (!member || member.connectionState !== "connected") {
      throw new RoomError("NOT_ROOM_MEMBER", "Player is not connected");
    }
    if (!this.world || !["playing", "paused", "completed"].includes(this.phase)) {
      throw new RoomError("INVALID_STATE", "Match cannot be restarted now", true);
    }
    if (!confirm) {
      if (!this.restartRequests.delete(playerId)) return;
      this.broadcastState();
      return;
    }
    if (this.restartRequests.has(playerId)) return;
    this.restartRequests.add(playerId);
    this.broadcastState();
    if (this.restartRequests.size !== 2) return;
    if (this.phase === "completed") this.startRun();
    else this.startLevel(true);
  }

  leave(playerId: string): void {
    if (!this.members.has(playerId)) return;
    if (this.isActive && this.world) {
      this.phase = "aborted";
      this.broadcast("match:aborted", {
        protocolVersion: PROTOCOL_VERSION,
        roomId: this.roomId,
        runId: this.runId!,
        reason: "player-left"
      });
      this.world.dispose();
      this.world = null;
    }
    this.members.delete(playerId);
    this.restartRequests.delete(playerId);
    this.phase = "waiting";
    this.reconnectDeadlineMs = null;
    if (this.members.size > 0) this.broadcastState();
  }

  disconnect(socketId: string): void {
    const member = this.orderedMembers.find((candidate) => candidate.socketId === socketId);
    if (!member) return;
    member.socketId = null;
    member.connectionState = "reconnecting";
    this.restartRequests.delete(member.playerId);
    member.reconnectDeadlineMs = this.clock.now() + RECONNECT_GRACE_MS;
    this.reconnectDeadlineMs = member.reconnectDeadlineMs;
    this.recoveryPlayerId = member.playerId;
    this.recoveryRequiresResume = this.phase === "playing";
    if (this.phase === "playing" && this.world) {
      this.world.setPaused(true, member.playerId);
      this.phase = "paused";
      this.broadcast("match:paused", {
        protocolVersion: PROTOCOL_VERSION,
        roomId: this.roomId,
        runId: this.runId!,
        pausedByPlayerId: member.playerId,
        serverTick: this.world.serverTick
      });
    }
    this.broadcastState();
  }

  reconnect(input: {
    roomCode: string;
    displayName: string;
    preferredElement: Element;
    preferredCharacter?: Character;
    reconnectToken?: string;
    playerId?: string;
    socketId: string;
  }): RoomMember {
    // 重连凭据按元素匹配；客户端可以携带角色，但只用来定位元素，
    // 不覆盖房间内已选的角色（角色由房间内选择决定）。
    const requestedElement = input.preferredCharacter
      ? elementForCharacter(input.preferredCharacter)
      : input.preferredElement;
    const member = this.orderedMembers.find(
      (candidate) =>
        candidate.reconnectToken === input.reconnectToken &&
        (input.playerId === undefined || candidate.playerId === input.playerId) &&
        candidate.displayName === input.displayName &&
        candidate.element === requestedElement
    );
    if (!member) throw new RoomError("NOT_ROOM_MEMBER", "Invalid reconnect credentials", true);
    if (member.connectionState === "disconnected") {
      throw new RoomError("NOT_ROOM_MEMBER", "Reconnect grace expired", true);
    }
    member.socketId = input.socketId;
    member.connectionState = "connected";
    member.reconnectDeadlineMs = null;
    member.connectionEpoch += 1;
    member.sequence.reset(0);
    member.pendingInputs.clear();
    member.latestInput = null;
    this.world?.resetInput(member.playerId);
    this.reconnectDeadlineMs = this.clock.now() + RESPAWN_PAUSE_COUNTDOWN_MS;
    this.recoveryPlayerId = member.playerId;
    this.emitter.emit(
      "room:reconnected",
      {
        protocolVersion: PROTOCOL_VERSION,
        roomId: this.roomId,
        playerId: member.playerId,
        connectionEpoch: member.connectionEpoch,
        reconnectToken: member.reconnectToken
      },
      input.socketId
    );
    this.sendFullState("reconnect", input.socketId);
    this.broadcastState();
    return member;
  }

  tick(): boolean {
    const now = this.clock.now();
    let expiredMember = false;
    for (const member of this.orderedMembers) {
      if (
        member.connectionState === "reconnecting" &&
        member.reconnectDeadlineMs !== null &&
        now >= member.reconnectDeadlineMs
      ) {
        this.members.delete(member.playerId);
        this.restartRequests.delete(member.playerId);
        expiredMember = true;
      }
    }
    if (expiredMember) {
      if (this.isActive) {
        this.phase = "aborted";
        this.broadcast("match:aborted", {
          protocolVersion: PROTOCOL_VERSION,
          roomId: this.roomId,
          runId: this.runId!,
          reason: "opponent-timeout"
        });
        this.world?.dispose();
        this.world = null;
      }
      this.phase = "waiting";
      this.reconnectDeadlineMs = null;
      this.recoveryPlayerId = null;
      this.recoveryRequiresResume = false;
      if (this.members.size > 0) this.broadcastState();
      return this.members.size > 0;
    }

    if (this.reconnectDeadlineMs !== null) {
      if (now < this.reconnectDeadlineMs) return true;
      const shouldResume =
        this.recoveryRequiresResume && this.phase === "paused" && this.world !== null;
      const resumedByPlayerId = this.recoveryPlayerId ?? this.hostPlayerId;
      this.reconnectDeadlineMs = null;
      this.recoveryPlayerId = null;
      this.recoveryRequiresResume = false;
      if (shouldResume && this.world) {
        this.world.setPaused(false, resumedByPlayerId);
        this.phase = "playing";
        this.broadcast("match:resumed", {
          protocolVersion: PROTOCOL_VERSION,
          roomId: this.roomId,
          runId: this.runId!,
          resumedByPlayerId,
          serverTick: this.world.serverTick
        });
        this.broadcastState();
      }
    }

    if (!this.world) return true;
    const previousPhase = this.world.phase;
    this.world.tick();
    this.flushWorldEvents();

    if (previousPhase === "countdown" && this.world.phase === "playing") {
      this.phase = "playing";
      this.broadcastState();
    }
    if (previousPhase === "playing" && this.world.phase === "level-cleared") {
      this.onLevelCleared();
      return true;
    }
    if (this.phase === "level-cleared") {
      this.transitionTicks += 1;
      if (this.transitionTicks >= LEVEL_TRANSITION_TICKS) {
        const nextLevel = this.levels[this.levelIndex + 1];
        if (nextLevel) {
          this.levelIndex += 1;
          this.startLevel();
        }
      }
      return true;
    }
    if (
      (this.world.phase === "playing" || this.world.phase === "countdown") &&
      this.world.serverTick % SNAPSHOT_INTERVAL_TICKS === 0
    ) {
      this.broadcast("game:snapshot", this.snapshot());
    }
    return true;
  }

  private snapshot(): GameSnapshot {
    const snapshot = this.world!.snapshot;
    return {
      ...snapshot,
      players: snapshot.players.map((player, index) => ({
        ...player,
        connectionEpoch: this.orderedMembers[index]?.connectionEpoch ?? 0
      }))
    };
  }

  private onLevelCleared(): void {
    const snapshot = this.snapshot();
    const elapsedTicks = this.world!.elapsedTicks;
    const nextLevel = this.levels[this.levelIndex + 1];
    this.retainAttemptStats(true);
    this.phase = nextLevel ? "level-cleared" : "completed";
    this.transitionTicks = 0;
    this.broadcast("match:level-cleared", {
      protocolVersion: PROTOCOL_VERSION,
      roomId: this.roomId,
      runId: this.runId!,
      levelAttemptId: snapshot.levelAttemptId,
      levelId: snapshot.levelId,
      elapsedTicks,
      nextLevelId: nextLevel?.level.id ?? null
    });
    if (!nextLevel) {
      this.broadcast("match:completed", {
        protocolVersion: PROTOCOL_VERSION,
        roomId: this.roomId,
        runId: this.runId!,
        elapsedTicks: this.totalElapsedTicks,
        totalDeaths: this.totalDeaths,
        collectedGems: this.totalCollectedGems
      });
    }
    this.broadcastState();
  }

  private flushWorldEvents(): void {
    for (const event of this.world?.drainEvents() ?? []) {
      this.broadcast("game:event", event);
    }
  }

  sendFullState(reason: GameFullState["reason"], socketId?: string): void {
    if (!this.world) return;
    const state = { ...this.snapshot(), reason };
    if (socketId) this.emitter.emit("game:full-state", state, socketId);
    else this.broadcast("game:full-state", state);
  }

  drainWorldEvents(): GameEvent[] {
    return this.world?.drainEvents() ?? [];
  }

  dispose(): void {
    this.world?.dispose();
    this.world = null;
  }
}

export class RoomManager {
  readonly rooms = new Map<string, Room>();
  private readonly roomsByCode = new Map<string, Room>();

  constructor(
    private readonly emitter: RoomEmitter,
    private readonly clock: Clock,
    /** Test-only catalog injection; network room creation always uses LEVELS. */
    private readonly levels: readonly Level[] = LEVELS
  ) {}

  create(input: Omit<CreateMember, "reconnectToken">): Room {
    if ([...this.rooms.values()].filter((room) => room.phase !== "aborted").length >= 100) {
      throw new RoomError("RATE_LIMITED", "Server room capacity reached", true);
    }
    let code = this.generateCode();
    while (this.roomsByCode.has(code)) code = this.generateCode();
    const room = new Room(
      { ...input, reconnectToken: randomBytes(32).toString("base64url") },
      this.emitter,
      this.clock,
      code,
      this.levels
    );
    this.rooms.set(room.roomId, room);
    this.roomsByCode.set(code, room);
    room.broadcastState();
    return room;
  }

  private generateCode(): string {
    return Array.from(
      { length: 6 },
      () => ROOM_CODE_ALPHABET[randomBytes(1)[0]! % ROOM_CODE_ALPHABET.length]
    ).join("");
  }

  join(
    input: Omit<CreateMember, "reconnectToken" | "playerId"> & {
      roomCode: string;
      playerId?: string;
      reconnectToken?: string;
    }
  ): Room {
    const room = this.roomsByCode.get(input.roomCode);
    if (!room) throw new RoomError("ROOM_NOT_FOUND", "Room not found", true);
    if (input.reconnectToken) {
      room.reconnect({
        roomCode: input.roomCode,
        displayName: input.displayName,
        preferredElement: input.preferredElement,
        ...(input.preferredCharacter !== undefined
          ? { preferredCharacter: input.preferredCharacter }
          : {}),
        reconnectToken: input.reconnectToken,
        socketId: input.socketId
      });
      return room;
    }
    if (!input.playerId) throw new RoomError("NOT_ROOM_MEMBER", "Player id is required");
    room.addMember({
      playerId: input.playerId,
      displayName: input.displayName,
      preferredElement: input.preferredElement,
      ...(input.preferredCharacter !== undefined
        ? { preferredCharacter: input.preferredCharacter }
        : {}),
      socketId: input.socketId,
      reconnectToken: randomBytes(32).toString("base64url")
    });
    return room;
  }

  get(roomId: string): Room {
    const room = this.rooms.get(roomId);
    if (!room) throw new RoomError("ROOM_NOT_FOUND", "Room not found", true);
    return room;
  }

  remove(room: Room): void {
    room.dispose();
    this.rooms.delete(room.roomId);
    this.roomsByCode.delete(room.roomCode);
  }
}
