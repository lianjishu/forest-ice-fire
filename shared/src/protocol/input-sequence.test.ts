import { describe, expect, it } from "vitest";
import { INPUT_BUFFER_SIZE, INPUT_GAP_TIMEOUT_MS } from "./constants.js";
import { InputSequenceTracker } from "./input-sequence.js";

describe("InputSequenceTracker", () => {
  it("applies contiguous inputs and drains buffered inputs", () => {
    const tracker = new InputSequenceTracker();
    expect(tracker.accept(1, 0).disposition).toBe("applied");
    expect(tracker.accept(3, 10).disposition).toBe("buffered");
    expect(tracker.accept(2, 20)).toEqual({ disposition: "applied", readySequences: [2, 3] });
    expect(tracker.lastAppliedSequence).toBe(3);
  });

  it("acknowledges duplicates without applying them", () => {
    const tracker = new InputSequenceTracker(4);
    expect(tracker.accept(4, 10)).toEqual({ disposition: "duplicate", readySequences: [] });
    expect(tracker.accept(2, 10).disposition).toBe("duplicate");
    expect(tracker.lastAppliedSequence).toBe(4);
  });

  it("reports a gap after the timeout", () => {
    const tracker = new InputSequenceTracker();
    tracker.accept(2, 1_000);
    expect(tracker.accept(2, 1_000 + INPUT_GAP_TIMEOUT_MS + 1).disposition).toBe("gap");
    expect(tracker.bufferedCount).toBe(0);
  });

  it("bounds the pending buffer", () => {
    const tracker = new InputSequenceTracker();
    for (let sequence = 2; sequence < INPUT_BUFFER_SIZE + 2; sequence += 1) {
      expect(tracker.accept(sequence, 0).disposition).toBe("buffered");
    }
    expect(tracker.accept(INPUT_BUFFER_SIZE + 2, 0).disposition).toBe("gap");
  });

  it("resets epoch-local state", () => {
    const tracker = new InputSequenceTracker(10);
    tracker.accept(12, 0);
    tracker.reset(0);
    expect(tracker.accept(1, 1).disposition).toBe("applied");
    expect(tracker.bufferedCount).toBe(0);
  });
});
