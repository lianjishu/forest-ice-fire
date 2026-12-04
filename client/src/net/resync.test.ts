import { describe, expect, it, vi } from "vitest";
import type { GameFullState, SyncResyncRequest } from "@forest-ice-fire/shared";
import { ResyncController } from "./resync";

describe("resync", () => {
  it("uses protocol reasons and resets all histories on full-state", () => {
    const request = vi.fn();
    const reset = vi.fn();
    const controller = new ResyncController(request, reset);
    controller.request("initial");
    controller.request("input-gap");
    controller.request("expired-snapshot");
    controller.request("event-gap");
    expect(request.mock.calls.map((call) => (call[0] as SyncResyncRequest).reason)).toEqual([
      "initial",
      "input-gap",
      "expired-snapshot",
      "event-gap"
    ]);
    controller.applyFullState({ reason: "resync" } as GameFullState);
    expect(reset).toHaveBeenCalledOnce();
  });
});
