import { describe, expect, it } from "vitest";
import { dynamicStateChanged } from "./dynamic-state";

const base = {
  collectedGemIds: ["forest-fire-1", "forest-ice-2"],
  activatedCheckpointIds: ["forest-checkpoint-1"]
};

describe("dynamicStateChanged", () => {
  it("returns false for unchanged id arrays", () => {
    expect(dynamicStateChanged(base, { ...base })).toBe(false);
  });

  it("returns true when a collected gem id is added", () => {
    expect(
      dynamicStateChanged(base, {
        ...base,
        collectedGemIds: [...base.collectedGemIds, "forest-fire-3"]
      })
    ).toBe(true);
  });

  it("returns true when a collected gem id is removed", () => {
    expect(
      dynamicStateChanged(base, {
        ...base,
        collectedGemIds: base.collectedGemIds.slice(0, 1)
      })
    ).toBe(true);
  });

  it("returns true when an activated checkpoint id is added", () => {
    expect(
      dynamicStateChanged(base, {
        ...base,
        activatedCheckpointIds: [...base.activatedCheckpointIds, "forest-checkpoint-2"]
      })
    ).toBe(true);
  });

  it("returns false for the same ids in a different order", () => {
    expect(
      dynamicStateChanged(base, {
        ...base,
        collectedGemIds: [...base.collectedGemIds].reverse(),
        activatedCheckpointIds: [...base.activatedCheckpointIds]
      })
    ).toBe(false);
  });
});
