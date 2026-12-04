import type { SyncPong } from "@forest-ice-fire/shared";
import { SNAPSHOT_EXPIRY_MS, TICK_MS } from "@forest-ice-fire/shared";

export class Clock {
  private offsetMs = 0;
  private sampled = false;
  private originMs: number | null = null;
  private pausedAtServerTime: number | null = null;
  rttMs = Number.POSITIVE_INFINITY;

  sample(now: number, pong: SyncPong): void {
    const rtt = now - pong.clientTime;
    if (rtt < 0 || rtt > SNAPSHOT_EXPIRY_MS * 2) return;
    const offset = pong.serverTime + rtt / 2 - now;
    if (!this.sampled || rtt <= this.rttMs) {
      this.offsetMs = offset;
      this.rttMs = rtt;
      this.sampled = true;
    }
  }

  anchor(serverTick: number, now: number): void {
    this.originMs = now + this.offsetMs - serverTick * TICK_MS;
    this.pausedAtServerTime = null;
  }

  pause(serverTick: number): void {
    this.pausedAtServerTime = serverTick * TICK_MS;
  }

  toServerTime(now: number): number {
    return this.pausedAtServerTime ?? now + this.offsetMs - (this.originMs ?? 0);
  }
}
