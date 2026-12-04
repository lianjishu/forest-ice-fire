import { PROTOCOL_VERSION, type PlayerInput } from "@forest-ice-fire/shared";
import { NEUTRAL_ACTION, type NamedAction } from "./actions";

export interface InputSender {
  start(getAction: () => NamedAction): void;
  stop(): void;
  configure(roomId: string, playerId: string): void;
  resetConnectionEpoch(epoch: number): void;
  dispatch(action: NamedAction, now?: number): PlayerInput | null;
  clear(): void;
  readonly current: NamedAction;
  readonly jumpPressId: number;
}

export interface InputSenderOptions {
  roomId: string;
  playerId: string;
  emit(input: PlayerInput): void;
  now?: () => number;
  setInterval?: (callback: () => void, ms: number) => ReturnType<typeof setInterval>;
  clearInterval?: (timer: ReturnType<typeof setInterval>) => void;
}

export function createInputSender(options: InputSenderOptions): InputSender {
  const now = options.now ?? Date.now;
  const schedule = options.setInterval ?? setInterval;
  const cancel = options.clearInterval ?? clearInterval;
  let timer: ReturnType<typeof setInterval> | null = null;
  let action: NamedAction = { ...NEUTRAL_ACTION };
  let running = false;
  let lastSentAt = Number.NEGATIVE_INFINITY;
  let inputSeq = 0;
  let jumpPressId = 0;
  let jumpEdgeConsumed = false;
  let connectionEpoch = 0;

  function dispatch(next: NamedAction, at = now()): PlayerInput | null {
    const changed =
      next.axis !== action.axis ||
      next.jumpHeld !== action.jumpHeld ||
      (next.jumpPressed && !jumpEdgeConsumed);
    if (!running || (!changed && at - lastSentAt < 1000 / 30)) return null;
    if (next.jumpPressed && !jumpEdgeConsumed) {
      jumpPressId += 1;
      jumpEdgeConsumed = true;
    }
    if (!next.jumpPressed) jumpEdgeConsumed = false;
    action = { ...next, jumpPressed: false };
    lastSentAt = at;
    const input: PlayerInput = {
      protocolVersion: PROTOCOL_VERSION,
      roomId: options.roomId,
      playerId: options.playerId,
      connectionEpoch,
      inputSeq: inputSeq++,
      axis: action.axis,
      jumpHeld: action.jumpHeld,
      jumpPressId
    };
    options.emit(input);
    return input;
  }

  return {
    start(getAction) {
      if (running) return;
      running = true;
      timer = schedule(() => dispatch(getAction()), 1000 / 30);
    },
    stop() {
      running = false;
      if (timer !== null) cancel(timer);
      timer = null;
      action = { ...NEUTRAL_ACTION };
      jumpEdgeConsumed = false;
    },
    configure(roomId, playerId) {
      this.stop();
      options.roomId = roomId;
      options.playerId = playerId;
    },
    resetConnectionEpoch(epoch) {
      this.stop();
      connectionEpoch = epoch;
      inputSeq = 0;
      lastSentAt = Number.NEGATIVE_INFINITY;
    },
    dispatch,
    clear() {
      this.stop();
    },
    get current() {
      return action;
    },
    get jumpPressId() {
      return jumpPressId;
    }
  };
}
