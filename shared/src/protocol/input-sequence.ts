import { INPUT_BUFFER_SIZE, INPUT_GAP_TIMEOUT_MS } from "./constants.js";

export type InputDisposition = "applied" | "duplicate" | "buffered" | "gap";

export interface InputSequenceResult {
  disposition: InputDisposition;
  readySequences: number[];
}

export class InputSequenceTracker {
  private lastApplied: number;
  private readonly pending = new Map<number, number>();

  constructor(startSequence = 0) {
    this.lastApplied = startSequence;
  }

  get lastAppliedSequence(): number {
    return this.lastApplied;
  }

  get bufferedCount(): number {
    return this.pending.size;
  }

  accept(sequence: number, nowMs: number): InputSequenceResult {
    const pendingSince = this.pending.get(sequence);
    if (pendingSince !== undefined && nowMs - pendingSince > INPUT_GAP_TIMEOUT_MS) {
      this.reset(sequence - 1);
      return { disposition: "gap", readySequences: [] };
    }

    if (sequence <= this.lastApplied) {
      return { disposition: "duplicate", readySequences: [] };
    }

    const oldestPending = this.pending.values().next().value as number | undefined;
    if (
      sequence > this.lastApplied + 1 &&
      oldestPending !== undefined &&
      nowMs - oldestPending > INPUT_GAP_TIMEOUT_MS
    ) {
      this.reset(sequence - 1);
      return { disposition: "gap", readySequences: [] };
    }

    if (sequence > this.lastApplied + 1) {
      if (this.pending.size >= INPUT_BUFFER_SIZE && !this.pending.has(sequence)) {
        return { disposition: "gap", readySequences: [] };
      }
      this.pending.set(sequence, nowMs);
      return { disposition: "buffered", readySequences: [] };
    }

    this.lastApplied = sequence;
    const readySequences = [sequence];
    let next = sequence + 1;
    while (this.pending.has(next)) {
      this.pending.delete(next);
      this.lastApplied = next;
      readySequences.push(next);
      next += 1;
    }
    return { disposition: "applied", readySequences };
  }

  reset(lastApplied: number): void {
    this.lastApplied = lastApplied;
    this.pending.clear();
  }
}
