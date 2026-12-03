import {
  REMOTE_INTERPOLATION_MS,
  StaticColliderGrid,
  createFixedRect,
  getLevel,
  toFixedPoint,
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
import { toRenderPixel, type RenderFrame } from "../view/render-state";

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
  let epoch = 0;
  let lastEventSeq = 0;
  let lastSnapshot: GameSnapshot | null = null;
  let disposed = false;
  let timer: ReturnType<typeof setInterval> | null = null;
  let smoothing = { x: 0, y: 0 };
  let softUntil = 0;
  let waitingForFullState = false;

  const resetHistory = (): void => {
    buffer.clear();
    correction.reset();
    smoothing = { x: 0, y: 0 };
    lastSnapshot = null;
    waitingForFullState = false;
  };
  const resync = new ResyncController((request) => {
    const roomId = deps.store.getState().room?.roomId ?? deps.store.getState().snapshot?.roomId;
    if (!roomId || waitingForFullState) return;
    waitingForFullState = true;
    deps.connection.emit("sync:resync-request", { ...request, roomId });
  }, resetHistory);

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
    const identityChanged =
      previous &&
      (previous.runId !== fullState.runId || previous.levelAttemptId !== fullState.levelAttemptId);
    const epochChanged = local?.connectionEpoch !== epoch;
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
    const identityChanged =
      previous &&
      (previous.runId !== snapshot.runId || previous.levelAttemptId !== snapshot.levelAttemptId);
    const hard =
      identityChanged ||
      local.connectionEpoch !== epoch ||
      !local.alive ||
      (previous &&
        (!localPlayer(previous)?.alive || local.deaths > (localPlayer(previous)?.deaths ?? 0))) ||
      (previous?.phase === "paused" && snapshot.phase === "playing");
    if (local.connectionEpoch !== epoch) {
      epoch = local.connectionEpoch;
      deps.sender.resetConnectionEpoch(epoch);
    }
    if (identityChanged) resetHistory();
    const pushResult = buffer.push(snapshot);
    if (pushResult === "input-gap" || snapshot.lastEventSeq > lastEventSeq + 1) {
      resync.request(resyncReasonFor(snapshot, lastEventSeq));
      return;
    }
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
    if (state.connection !== "connected" || state.snapshot?.phase !== "playing") return;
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
    const elements = new Map(
      state.room?.players.map((player) => [player.playerId, player.element] as const) ?? []
    );
    const frame: RenderFrame = {
      level,
      players: remoteSnapshot.players.map((player) => ({
        playerId: player.playerId,
        x: player.x,
        y: player.y,
        vx: player.vx,
        vy: player.vy,
        grounded: player.grounded,
        element: elements.get(player.playerId) ?? "fire",
        facing: player.facing,
        alive: player.alive,
        invulnerable: player.invulnerableTicks > 0,
        local: player.playerId === localId
      })),
      collectedGemIds: remoteSnapshot.collectedGemIds,
      activatedCheckpointIds: remoteSnapshot.activatedCheckpointIds
    };
    deps.game.registry.set("renderFrame", frame);
  }

  const unsubscribe = deps.store.subscribe(() => {
    const state = deps.store.getState();
    const roomId = state.room?.roomId ?? "";
    if (roomId && roomId !== configuredRoomId && state.localPlayerId) {
      localId = state.localPlayerId;
      configuredRoomId = roomId;
      deps.sender.configure(roomId, localId);
    }
    if (state.screen !== "game") deps.sender.clear();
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
          deps.sender.configure(deps.store.getState().room?.roomId ?? "", credentials.playerId);
          deps.sender.resetConnectionEpoch(epoch);
          break;
        }
        case "room:reconnected": {
          const credentials = payload as ServerEventPayloads["room:reconnected"];
          epoch = credentials.connectionEpoch;
          localId = credentials.playerId;
          resetHistory();
          deps.sender.configure(deps.store.getState().room?.roomId ?? "", localId);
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
