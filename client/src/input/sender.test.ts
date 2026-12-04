import { describe, expect, it, vi } from "vitest";
import { createInputSender } from "./sender";

function setup() {
  const emit = vi.fn();
  let now = 0;
  const sender = createInputSender({
    roomId: "room",
    playerId: "p1",
    emit,
    now: () => now
  });
  sender.start(() => ({ axis: 0, jumpHeld: false, jumpPressed: false }));
  return { sender, emit, advance: (ms: number) => (now += ms) };
}

describe("input sender", () => {
  it("throttles unchanged input to 30 Hz and sends changes immediately", () => {
    const { sender, advance } = setup();
    expect(sender.dispatch({ axis: 1, jumpHeld: false, jumpPressed: false })).toMatchObject({
      inputSeq: 0,
      axis: 1
    });
    advance(10);
    expect(sender.dispatch({ axis: 1, jumpHeld: false, jumpPressed: false })).toBeNull();
    expect(sender.dispatch({ axis: -1, jumpHeld: false, jumpPressed: false })).toMatchObject({
      inputSeq: 1
    });
    advance(40);
    expect(sender.dispatch({ axis: -1, jumpHeld: false, jumpPressed: false })).toMatchObject({
      inputSeq: 2
    });
  });

  it("resets sequence on reconnect but preserves jump press ids", () => {
    const { sender, advance } = setup();
    sender.dispatch({ axis: 0, jumpHeld: true, jumpPressed: true });
    advance(40);
    sender.resetConnectionEpoch(7);
    sender.start(() => ({ axis: 0, jumpHeld: false, jumpPressed: false }));
    const input = sender.dispatch({ axis: 1, jumpHeld: true, jumpPressed: true });
    expect(input).toMatchObject({ connectionEpoch: 7, inputSeq: 0, jumpPressId: 2 });
  });

  it("stops sending while paused or disconnected", () => {
    const { sender, advance } = setup();
    sender.stop();
    advance(40);
    expect(sender.dispatch({ axis: 1, jumpHeld: false, jumpPressed: false })).toBeNull();
    expect(sender.current.axis).toBe(0);
  });
});
