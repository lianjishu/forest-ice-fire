import { toFixedPoint, type SnapshotPlayer } from "@forest-ice-fire/shared";
import type { PredictionFrame } from "./prediction";

export interface CorrectionResult {
  kind: "none" | "soft" | "hard";
  renderFrom: { x: number; y: number };
  renderTo: { x: number; y: number };
  durationMs: number;
}

export class CorrectionController {
  private logical: { x: number; y: number } | null = null;

  apply(
    authoritative: SnapshotPlayer,
    predicted: PredictionFrame,
    forceHard = false
  ): CorrectionResult {
    const target = { x: authoritative.x, y: authoritative.y };
    const from = {
      x: predicted.state.position.x / 256,
      y: predicted.state.position.y / 256
    };
    this.logical = { x: toFixedPoint(from.x), y: toFixedPoint(from.y) };
    const error = Math.hypot(from.x - target.x, from.y - target.y);
    if (forceHard || error > 24 || !authoritative.alive) {
      this.logical = { x: toFixedPoint(target.x), y: toFixedPoint(target.y) };
      return { kind: "hard", renderFrom: from, renderTo: target, durationMs: 0 };
    }
    if (error <= 12) {
      return { kind: "soft", renderFrom: from, renderTo: target, durationMs: 80 };
    }
    return { kind: "none", renderFrom: from, renderTo: from, durationMs: 0 };
  }

  reset(): void {
    this.logical = null;
  }

  get logicalPosition(): { x: number; y: number } | null {
    return this.logical;
  }
}
