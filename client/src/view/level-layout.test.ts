import { describe, expect, it } from "vitest";
import { LEVELS, type Level } from "@forest-ice-fire/shared";

/**
 * Horizontal clearance, in world pixels, that a decoration's bottom-center anchor must keep from
 * every reserved object span. It is intentionally a flat anchor margin instead of per-theme sprite
 * sizes so the rule is stable across art changes: a decoration whose anchor lands inside the
 * expanded span renders on top of a hazard, checkpoint or exit.
 */
const DECORATION_ANCHOR_MARGIN_PX = 40;

interface ReservedSpan {
  id: string;
  x0: number;
  x1: number;
}

function reservedSpans(level: Level): ReservedSpan[] {
  const spans: ReservedSpan[] = [];
  for (const hazard of level.hazards) {
    spans.push({ id: hazard.id, x0: hazard.x, x1: hazard.x + hazard.width });
  }
  for (const checkpoint of level.checkpoints) {
    spans.push({ id: checkpoint.id, x0: checkpoint.x, x1: checkpoint.x + checkpoint.width });
  }
  for (const exit of level.exits) {
    spans.push({ id: exit.id, x0: exit.x, x1: exit.x + exit.width });
  }
  return spans;
}

describe("level decoration layout", () => {
  it("keeps every hand-placed decoration clear of hazards, checkpoints and exits", () => {
    const violations: string[] = [];
    for (const level of LEVELS) {
      const spans = reservedSpans(level);
      for (const decoration of level.decorations) {
        for (const span of spans) {
          const withinExpandedSpan =
            decoration.x >= span.x0 - DECORATION_ANCHOR_MARGIN_PX &&
            decoration.x <= span.x1 + DECORATION_ANCHOR_MARGIN_PX;
          if (withinExpandedSpan) {
            violations.push(
              `${level.id}: decoration ${decoration.id} (x=${decoration.x}) is within ` +
                `${DECORATION_ANCHOR_MARGIN_PX}px of ${span.id} span [${span.x0}, ${span.x1}]`
            );
          }
        }
      }
    }
    expect(violations).toEqual([]);
  });
});
