import { describe, expect, it } from "vitest";
import { KEY_ACTIONS, NEUTRAL_ACTION, isGameplayKey } from "./actions";

describe("named actions", () => {
  it("maps only the approved desktop keys", () => {
    expect(KEY_ACTIONS).toMatchObject({
      KeyA: "left",
      ArrowLeft: "left",
      KeyD: "right",
      ArrowRight: "right",
      Space: "jump",
      KeyW: "jump",
      ArrowUp: "jump"
    });
    expect(isGameplayKey("KeyZ")).toBe(false);
    expect(NEUTRAL_ACTION).toEqual({ axis: 0, jumpHeld: false, jumpPressed: false });
  });
});
