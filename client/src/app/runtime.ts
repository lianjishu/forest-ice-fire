import {
  REMOTE_INTERPOLATION_MS,
  StaticColliderGrid,
  createFixedRect,
  getLevel,
  toFixedPoint,
  elementForCharacter,
  type ClientEventName,
  type ClientEventPayloads,
  type GameEvent,
  type GameFullState,
  type GameSnapshot,
  type ServerEventName,
  type ServerEventPayloads,
  type SnapshotPlayer,
  type SyncResyncRequest
} from "@forest-ice-fire/shared";
import type { AppStore } from "./store";
import type { ScreenController } from "./screen-controller";
import type { ActionSampler } from "../input/sampler";
import type { InputSender } from "../input/sender";
import type { PredictionController } from "../net/prediction";
import { Clock } from "../net/clock";
import { SnapshotBuffer } from "../net/snapshot-buffer";
import { CorrectionController } from "../net/correction";
import { ResyncController } from "../net/resync";
import { interpolateRemote } from "../net/interpolation";
import { toRenderPixel, characterForPlayer, type RenderFrame } from "../view/render-state";

/** How long to wait for a resync reply before allowing another request. */
const RESYNC_TIMEOUT_MS = 2_000;

export interface RuntimeConnection {
  emit<K extends ClientEventName>(event: K, payload: ClientEventPayloads[K]): void;
}

export interface RuntimeGame {
  registry: {
    set(key: string, value: unknown): void;
    get(key: string): unknown;
  };
}

export interface Runtime {
  applyServerEvent<K extends ServerEventName>(event: K, payload: ServerEventPayloads[K]): void;
  onConnected(): void;
  onDisconnected(): void;
  dispose(): void;
}

export interface RuntimeDependencies {
  store: AppStore;
  connection: RuntimeConnection;
  screenController: ScreenController;
  sampler: ActionSampler;
  sender: InputSender;
  prediction: PredictionController;
  game?: RuntimeGame;
  now?: () => number;
  schedule?: (callback: () => void, ms: number) => ReturnType<typeof setInterval>;
  cancel?: (timer: ReturnType<typeof setInterval>) => void;
}

export function createRuntime(deps: RuntimeDependencies): Runtime {
  const now = deps.now ?? Date.now;
  const schedule = deps.schedule ?? setInterval;
  const cancel = deps.cancel ?? clearInterval;
  const buffer = new SnapshotBuffer();
  const clock = new Clock();
  const correction = new CorrectionController();
  let localId: string | null = deps.store.getState().localPlayerId;
  let configuredRoomId: string | null = null;
  let configuredPlayerId: string | null = null;
  let epoch = 0;
  let lastEventSeq = 0;
  let lastSnapshot: GameSnapshot | null = null;
  let disposed = false;
  let timer: ReturnType<typeof setInterval> | null = null;
  let smoothing = { x: 0, y: 0 };
  let softUntil = 0;
  let waitingForFullState = false;
  let resyncRequestedAt = 0;

  const resetHistory = (): void => {
    buffer.clear();
    correction.reset();
    smoothing = { x: 0, y: 0 };
    lastSnapshot = null;
    waitingForFullState = false;
  };
  const resync = new ResyncController((request) => {
    const roomId = deps.store.getState().room?.roomId ?? deps.store.getState().snapshot?.roomId;
    if (!roomId) return;
    if (waitingForFullState && now() - resyncRequestedAt < RESYNC_TIMEOUT_MS) return;
    waitingForFullState = true;
    resyncRequestedAt = now();
    deps.connection.emit("sync:resync-request", { ...request, roomId });
  }, resetHistory);

  /**
   * 旧连接 epoch 的快照必须丢弃：把 epoch 回退会让此后所有输入都被服务端判为
   * STALE_EPOCH，客户端永久卡死。同一 attempt 内 tick 不递增的快照是重复或乱序，
   * 直接忽略，避免 ack 与预测历史回退。
   */
  function isStaleSnapshot(snapshot: GameSnapshot): boolean {
    if (!lastSnapshot) return false;
    if (
      snapshot.runId !== lastSnapshot.runId ||
      snapshot.levelAttemptId !== lastSnapshot.levelAttemptId
    ) {
      return false;
    }
    return snapshot.serverTick <= lastSnapshot.serverTick;
  }

  function localPlayer(snapshot: GameSnapshot): SnapshotPlayer | undefined {
    return snapshot.players.find((player) => player.playerId === localId);
  }

  function colliders(snapshot: GameSnapshot) {
    const level = getLevel(snapshot.levelId);
    return new StaticColliderGrid(
      level.level.platforms.map((platform) => ({
        kind: platform.oneWay ? "oneWay" : "solid",
        bounds: createFixedRect(
          toFixedPoint(platform.x),
          toFixedPoint(platform.y),
          toFixedPoint(platform.width),
          toFixedPoint(platform.height)
        )
      }))
    );
  }

  function hardReset(snapshot: GameSnapshot): void {
    const local = localPlayer(snapshot);
    if (!local) return;
    deps.prediction.reset(local, colliders(snapshot));
    deps.sender.clear();
    correction.reset();
    smoothing = { x: 0, y: 0 };
    lastSnapshot = snapshot;
  }

  function applyFullState(fullState: GameFullState): void {
    const previous = lastSnapshot;
    const local = localPlayer(fullState);
    if (
      previous &&
      local &&
      previous.runId === fullState.runId &&
      previous.levelAttemptId === fullState.levelAttemptId &&
      (local.connectionEpoch < epoch || fullState.serverTick < previous.serverTick)
    ) {
      // 迟到的旧 full-state：不覆盖更新的状态。
      return;
    }
    const identityChanged =
      previous &&
      (previous.runId !== fullState.runId || previous.levelAttemptId !== fullState.levelAttemptId);
    const epochChanged = local !== undefined && local.connectionEpoch > epoch;
    waitingForFullState = false;
    resetHistory();
    if (local && epochChanged) {
      epoch = local.connectionEpoch;
      deps.sender.resetConnectionEpoch(epoch);
      deps.sampler.clear();
    }
    lastEventSeq = fullState.lastEventSeq;
    clock.anchor(fullState.serverTick, now());
    if (fullState.phase === "paused") clock.pause(fullState.serverTick);
    buffer.push(fullState);
    if (
      !local ||
      epochChanged ||
      identityChanged ||
      fullState.phase !== "playing" ||
      !local.alive
    ) {
      hardReset(fullState);
    } else {
      deps.prediction.resynchronize(local, colliders(fullState));
    }
    lastSnapshot = fullState;
    deps.store.setState({ events: [], snapshot: fullState });
    if (fullState.phase === "playing") startSender();
  }

  function applySnapshot(snapshot: GameSnapshot): void {
    const state = deps.store.getState();
    const previous = lastSnapshot;
    const local = localPlayer(snapshot);
    if (!local) return;
    // 迟到/重复/旧 epoch 的快照一律丢弃：否则会把已确认的输入序号、预测历史和
    // connectionEpoch 回退，之后客户端所有输入都会被服务端判为 STALE_EPOCH。
    if (isStaleSnapshot(snapshot)) return;
    if (local.connectionEpoch < epoch) return;
    const identityChanged =
      previous &&
      (previous.runId !== snapshot.runId || previous.levelAttemptId !== snapshot.levelAttemptId);
    const hard =
      identityChanged ||
      local.connectionEpoch > epoch ||
      !local.alive ||
      (previous &&
        (!localPlayer(previous)?.alive || local.deaths > (localPlayer(previous)?.deaths ?? 0))) ||
      (previous?.phase === "paused" && snapshot.phase === "playing");
    if (local.connectionEpoch > epoch) {
      epoch = local.connectionEpoch;
      deps.sender.resetConnectionEpoch(epoch);
    }
    if (identityChanged) resetHistory();
    const pushResult = buffer.push(snapshot);
    if (pushResult === "input-gap" || snapshot.lastEventSeq > lastEventSeq + 1) {
      resync.request(resyncReasonFor(snapshot, lastEventSeq));
      return;
    }
    // 收到连续快照即说明数据链路已恢复，解除重同步等待；否则一次丢失的 full-state
    // 会让客户端永久不再发起重同步。缺口期间保持等待，避免每个快照都重发请求。
    waitingForFullState = false;
    lastEventSeq = Math.max(lastEventSeq, snapshot.lastEventSeq);
    if (snapshot.phase === "paused") clock.pause(snapshot.serverTick);
    else if (previous?.phase === "paused") clock.anchor(snapshot.serverTick, now());
    if (hard) {
      hardReset(snapshot);
      if (snapshot.phase === "playing") startSender();
      return;
    }
    deps.prediction.acknowledge(local.ackInputSeq, local);
    if (deps.prediction.needsHardCorrection) {
      resync.request("input-gap");
      return;
    }
    const pending = deps.prediction.pendingInputSeqs;
    const frame = {
      inputSeq: pending[pending.length - 1] ?? local.ackInputSeq,
      action: deps.sender.current,
      state: deps.prediction.hiddenState
    };
    const result = correction.apply(local, frame);
    if (result.kind === "hard") {
      hardReset(snapshot);
    } else if (result.kind === "soft") {
      smoothing = {
        x: result.renderFrom.x - result.renderTo.x,
        y: result.renderFrom.y - result.renderTo.y
      };
      softUntil = now() + result.durationMs;
    }
    lastSnapshot = snapshot;
    if (snapshot.phase !== "playing") deps.sender.clear();
    else startSender();
    if (state.connection !== "connected") deps.sender.clear();
  }

  function applyGameEvent(event: GameEvent): void {
    if (event.eventSeq > lastEventSeq + 1) {
      resync.request("event-gap");
      return;
    }
    lastEventSeq = Math.max(lastEventSeq, event.eventSeq);
    if (event.kind === "player-died" && event.playerId === localId) deps.sender.clear();
    if (event.kind === "player-respawned" && event.playerId === localId) {
      deps.sampler.clear();
      deps.sender.clear();
    }
  }

  function startSender(): void {
    const state = deps.store.getState();
    if (
      state.connection !== "connected" ||
      state.screen !== "game" ||
      state.snapshot?.phase !== "playing"
    ) {
      return;
    }
    deps.sender.start(() => deps.sender.current);
  }

  function predictionTick(): void {
    const state = deps.store.getState();
    if (
      state.connection !== "connected" ||
      state.screen !== "game" ||
      state.snapshot?.phase !== "playing" ||
      lastSnapshot?.phase !== "playing"
    )
      return;
    const action = deps.sampler.sample();
    const input = deps.sender.dispatch(action, now());
    if (input) deps.prediction.queue(action, input.inputSeq);
    deps.prediction.step();
  }

  function renderTick(): void {
    const state = deps.store.getState();
    const snapshot = state.snapshot;
    if (!snapshot || !deps.game || state.connection !== "connected") return;
    const serverTime = clock.toServerTime(now());
    const expiry = buffer.needsResync(serverTime);
    if (expiry && snapshot.phase === "playing") resync.request(expiry);
    const pair = buffer.getInterpolationPair(serverTime - REMOTE_INTERPOLATION_MS);
    let remoteSnapshot = pair
      ? interpolateRemote(
          pair.before,
          pair.after,
          interpolationAlpha(
            pair.before.serverTick,
            pair.after.serverTick,
            serverTime - REMOTE_INTERPOLATION_MS
          ),
          localId ?? ""
        )
      : (buffer.getLatest() ?? snapshot);
    if (!localId) return;
    const local = localPlayer(remoteSnapshot);
    if (!local) return;
    if (now() > softUntil) smoothing = { x: 0, y: 0 };
    else smoothing = { x: smoothing.x * 0.68, y: smoothing.y * 0.68 };
    const predicted = deps.prediction.hiddenState;
    remoteSnapshot = {
      ...remoteSnapshot,
      players: remoteSnapshot.players.map((player) =>
        player.playerId === localId
          ? {
              ...player,
              x: toRenderPixel(predicted.position.x) + smoothing.x,
              y: toRenderPixel(predicted.position.y) + smoothing.y
            }
          : player
      )
    };
    const level = getLevel(snapshot.levelId).level;
    const characters = new Map(
      state.room?.players.map((player) => [player.playerId, player.character] as const) ?? []
    );
    const frame: RenderFrame = {
      level,
      players: remoteSnapshot.players.map((player) => {
        const character = characterForPlayer(characters, player.playerId);
        return {
          playerId: player.playerId,
          x: player.x,
          y: player.y,
          vx: player.vx,
          vy: player.vy,
          grounded: player.grounded,
          character,
          element: elementForCharacter(character),
          facing: player.facing,
          alive: player.alive,
          invulnerable: player.invulnerableTicks > 0,
          local: player.playerId === localId
        };
      }),
      collectedGemIds: remoteSnapshot.collectedGemIds,
      activatedCheckpointIds: remoteSnapshot.activatedCheckpointIds
    };
    deps.game.registry.set("renderFrame", frame);
  }

  function configureSenderIdentity(): void {
    const state = deps.store.getState();
    const roomId = state.room?.roomId;
    if (
      !roomId ||
      !state.localPlayerId ||
      (roomId === configuredRoomId && state.localPlayerId === configuredPlayerId)
    ) {
      return;
    }
    localId = state.localPlayerId;
    configuredRoomId = roomId;
    configuredPlayerId = state.localPlayerId;
    deps.sender.configure(roomId, localId);
  }

  let previousScreen = deps.store.getState().screen;
  const unsubscribe = deps.store.subscribe(() => {
    const state = deps.store.getState();
    configureSenderIdentity();
    if (state.screen !== "game") {
      deps.sender.clear();
      deps.sampler.clear();
    } else if (previousScreen !== "game") {
      startSender();
    }
    previousScreen = state.screen;
  });
  timer = schedule(() => {
    predictionTick();
    renderTick();
  }, 1000 / 60);

  return {
    applyServerEvent(event, payload) {
      if (disposed) return;
      switch (event) {
        case "sync:pong":
          clock.sample(now(), payload as ServerEventPayloads["sync:pong"]);
          break;
        case "room:credentials": {
          const credentials = payload as ServerEventPayloads["room:credentials"];
          epoch = credentials.connectionEpoch;
          configureSenderIdentity();
          deps.sender.resetConnectionEpoch(epoch);
          break;
        }
        case "room:reconnected": {
          const credentials = payload as ServerEventPayloads["room:reconnected"];
          epoch = credentials.connectionEpoch;
          localId = credentials.playerId;
          resetHistory();
          configureSenderIdentity();
          deps.sender.resetConnectionEpoch(epoch);
          break;
        }
        case "game:full-state":
          applyFullState(payload as GameFullState);
          break;
        case "match:paused": {
          const paused = payload as ServerEventPayloads["match:paused"];
          clock.pause(paused.serverTick);
          deps.sampler.clear();
          deps.sender.clear();
          if (lastSnapshot) {
            lastSnapshot = {
              ...lastSnapshot,
              phase: "paused",
              pausedByPlayerId: paused.pausedByPlayerId
            };
          }
          break;
        }
        case "match:level-cleared": {
          deps.sampler.clear();
          deps.sender.clear();
          if (lastSnapshot) lastSnapshot = { ...lastSnapshot, phase: "level-cleared" };
          break;
        }
        case "match:resumed": {
          const resumed = payload as ServerEventPayloads["match:resumed"];
          clock.anchor(resumed.serverTick, now());
          if (lastSnapshot) {
            lastSnapshot = { ...lastSnapshot, phase: "playing", pausedByPlayerId: null };
          }
          break;
        }
        case "game:snapshot":
          applySnapshot(payload as GameSnapshot);
          break;
        case "game:event":
          applyGameEvent(payload as GameEvent);
          break;
      }
    },
    onConnected() {
      deps.sender.resetConnectionEpoch(epoch);
    },
    onDisconnected() {
      deps.sender.clear();
      deps.sampler.clear();
    },
    dispose() {
      disposed = true;
      unsubscribe();
      if (timer !== null) cancel(timer);
      deps.sender.clear();
    }
  };
}

function interpolationAlpha(beforeTick: number, afterTick: number, serverTime: number): number {
  const before = beforeTick * (1000 / 60);
  const after = afterTick * (1000 / 60);
  return after === before ? 1 : Math.max(0, Math.min(1, (serverTime - before) / (after - before)));
}

function resyncReasonFor(
  snapshot: GameSnapshot,
  previousEventSeq: number
): SyncResyncRequest["reason"] {
  return snapshot.lastEventSeq > previousEventSeq + 1 ? "event-gap" : "input-gap";
}
