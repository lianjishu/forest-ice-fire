import {
  DEFAULT_CHARACTER_TUNING,
  FIXED_POINT_SCALE,
  TICK_RATE_HZ,
  createCharacterState,
  stepCharacter,
  toFixedPoint,
  type ColliderSource,
  type SnapshotPlayer
} from "@forest-ice-fire/shared";
import type { NamedAction } from "../input/actions";

export interface PredictionFrame {
  inputSeq: number;
  action: NamedAction;
  state: ReturnType<typeof createCharacterState>;
}

export interface PredictionApi {
  reset(snapshot: SnapshotPlayer, colliders: ColliderSource): void;
  resynchronize(snapshot: SnapshotPlayer, colliders: ColliderSource): void;
  queue(action: NamedAction, inputSeq: number): void;
  step(): ReturnType<typeof createCharacterState>;
  acknowledge(ackInputSeq: number, authoritative: SnapshotPlayer): void;
  readonly pendingInputSeqs: readonly number[];
  readonly needsHardCorrection: boolean;
  readonly hiddenState: ReturnType<typeof createCharacterState>;
}

function fromSnapshot(snapshot: SnapshotPlayer): ReturnType<typeof createCharacterState> {
  return {
    position: { x: toFixedPoint(snapshot.x), y: toFixedPoint(snapshot.y) },
    velocity: {
      x: Math.round((snapshot.vx * FIXED_POINT_SCALE) / TICK_RATE_HZ),
      y: Math.round((snapshot.vy * FIXED_POINT_SCALE) / TICK_RATE_HZ)
    },
    grounded: snapshot.grounded,
    coyoteTicksRemaining: snapshot.grounded ? DEFAULT_CHARACTER_TUNING.coyoteTicks : 0,
    jumpBufferTicksRemaining: 0,
    jumpCutApplied: snapshot.vy < 0
  };
}

export class PredictionController implements PredictionApi {
  private state: ReturnType<typeof createCharacterState> | null = null;
  private colliders: ColliderSource = [];
  private history: PredictionFrame[] = [];
  private currentAction: NamedAction = { axis: 0, jumpHeld: false, jumpPressed: false };
  private hardCorrection = false;

  reset(snapshot: SnapshotPlayer, colliders: ColliderSource): void {
    this.state = fromSnapshot(snapshot);
    this.colliders = colliders;
    this.history = [];
    this.currentAction = { axis: 0, jumpHeld: false, jumpPressed: false };
    this.hardCorrection = false;
  }

  resynchronize(snapshot: SnapshotPlayer, colliders: ColliderSource): void {
    this.state = fromSnapshot(snapshot);
    this.colliders = colliders;
    this.hardCorrection = false;
    this.acknowledge(snapshot.ackInputSeq, snapshot);
  }

  queue(action: NamedAction, inputSeq: number): void {
    this.currentAction = { ...action, jumpPressed: false };
    if (this.history.some((frame) => frame.inputSeq === inputSeq)) return;
    this.history.push({
      inputSeq,
      action: { ...action },
      state: this.state ?? createCharacterState({ x: 0, y: 0 })
    });
    if (this.history.length > 120) this.history.shift();
  }

  step(): ReturnType<typeof createCharacterState> {
    if (!this.state) throw new Error("Prediction must be reset before stepping");
    const frame = this.history[this.history.length - 1];
    const action = frame?.action ?? this.currentAction;
    this.state = stepCharacter(
      this.state,
      {
        horizontal: action.axis,
        jumpHeld: action.jumpHeld,
        jumpPressed: action.jumpPressed
      },
      this.colliders
    );
    if (frame) frame.action = { ...action, jumpPressed: false };
    return this.state;
  }

  acknowledge(ackInputSeq: number, authoritative: SnapshotPlayer): void {
    if (!this.state) return;
    this.state = fromSnapshot(authoritative);
    this.history = this.history.filter((frame) => frame.inputSeq > ackInputSeq);
    const expected = ackInputSeq + 1;
    if (this.history.length > 0 && this.history[0]!.inputSeq !== expected && ackInputSeq !== 0) {
      this.hardCorrection = true;
      return;
    }
    for (const frame of this.history) {
      this.state = stepCharacter(
        this.state,
        {
          horizontal: frame.action.axis,
          jumpHeld: frame.action.jumpHeld,
          jumpPressed: frame.action.jumpPressed
        },
        this.colliders
      );
      frame.state = this.state;
      frame.action = { ...frame.action, jumpPressed: false };
    }
  }

  get pendingInputSeqs(): readonly number[] {
    return this.history.map((frame) => frame.inputSeq);
  }

  get needsHardCorrection(): boolean {
    return this.hardCorrection;
  }

  get hiddenState(): ReturnType<typeof createCharacterState> {
    return this.state ?? createCharacterState({ x: 0, y: 0 });
  }
}
