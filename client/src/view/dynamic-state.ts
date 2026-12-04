import type { RenderFrame } from "./render-state";

/** The parts of a render frame that the dynamic graphics layer is painted from. */
export type DynamicState = Pick<RenderFrame, "collectedGemIds" | "activatedCheckpointIds">;

/** Order-insensitive set equality for id lists. */
function sameIdSet(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const set = new Set(a);
  if (set.size !== new Set(b).size) return false;
  for (const id of b) {
    if (!set.has(id)) return false;
  }
  return true;
}

/**
 * True when the collected-gem or activated-checkpoint sets differ.
 *
 * The dynamic graphics layer (gems, checkpoints, exits) is a single Phaser graphics buffer, so it
 * only needs repainting when one of these sets actually changes - never once per frame.
 */
export function dynamicStateChanged(prev: DynamicState, next: DynamicState): boolean {
  return (
    !sameIdSet(prev.collectedGemIds, next.collectedGemIds) ||
    !sameIdSet(prev.activatedCheckpointIds, next.activatedCheckpointIds)
  );
}
