import type { GameFullState, SyncResyncRequest } from "@forest-ice-fire/shared";

export class ResyncController {
  private lastReason: SyncResyncRequest["reason"] | null = null;

  constructor(
    private readonly send: (request: SyncResyncRequest) => void,
    private readonly resetHistory: () => void
  ) {}

  request(reason: SyncResyncRequest["reason"]): void {
    this.lastReason = reason;
    this.send({ protocolVersion: 1, roomId: "", reason });
  }

  applyFullState(_fullState: GameFullState): void {
    this.resetHistory();
  }

  get requestedReason(): SyncResyncRequest["reason"] | null {
    return this.lastReason;
  }
}
