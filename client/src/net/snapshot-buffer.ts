import {
  SNAPSHOT_EXPIRY_MS,
  SNAPSHOT_INTERVAL_TICKS,
  type GameSnapshot
} from "@forest-ice-fire/shared";

export type SnapshotPushResult = "ready" | "input-gap";

export interface InterpolationPair {
  before: GameSnapshot;
  after: GameSnapshot;
}

export class SnapshotBuffer {
  private snapshots: GameSnapshot[] = [];
  private latest: GameSnapshot | null = null;

  push(snapshot: GameSnapshot): SnapshotPushResult {
    if (
      this.latest &&
      (snapshot.runId !== this.latest.runId ||
        snapshot.levelAttemptId !== this.latest.levelAttemptId)
    ) {
      this.clear();
    }
    if (this.latest && snapshot.serverTick <= this.latest.serverTick) return "ready";
    const result =
      this.latest && snapshot.serverTick - this.latest.serverTick > SNAPSHOT_INTERVAL_TICKS + 1
        ? "input-gap"
        : "ready";
    this.snapshots.push(snapshot);
    this.latest = snapshot;
    this.snapshots = this.snapshots.filter(
      (candidate, index, all) =>
        index >= all.length - 2 ||
        candidate.serverTick >= snapshot.serverTick - SNAPSHOT_INTERVAL_TICKS * 2
    );
    return result;
  }

  getInterpolationPair(serverTimeMs: number): InterpolationPair | null {
    if (!this.latest) return null;
    const newestAge = serverTimeMs - this.latest.serverTick * (1000 / 60);
    if (newestAge > SNAPSHOT_EXPIRY_MS) return null;
    if (this.snapshots.length < 2) return null;
    let before = this.snapshots[0]!;
    let after = this.snapshots[this.snapshots.length - 1]!;
    for (let index = 0; index < this.snapshots.length - 1; index += 1) {
      const candidateBefore = this.snapshots[index]!;
      const candidateAfter = this.snapshots[index + 1]!;
      const beforeTime = candidateBefore.serverTick * (1000 / 60);
      const afterTime = candidateAfter.serverTick * (1000 / 60);
      if (serverTimeMs >= beforeTime && serverTimeMs < afterTime) {
        before = candidateBefore;
        after = candidateAfter;
        break;
      }
      if (serverTimeMs > afterTime) before = candidateBefore;
    }
    return { before, after };
  }

  getLatest(): GameSnapshot | null {
    return this.latest;
  }

  needsResync(serverTimeMs: number): "expired-snapshot" | null {
    if (!this.latest) return null;
    return serverTimeMs - this.latest.serverTick * (1000 / 60) > SNAPSHOT_EXPIRY_MS
      ? "expired-snapshot"
      : null;
  }

  clear(): void {
    this.snapshots = [];
    this.latest = null;
  }
}
