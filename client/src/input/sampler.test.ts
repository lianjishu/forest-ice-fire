// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { createActionSampler } from "./sampler";

class FakeWindow {
  listeners = new Map<string, Set<(event: unknown) => void>>();
  document = { activeElement: null as unknown };
  addEventListener(event: string, handler: (event: unknown) => void): void {
    const listeners = this.listeners.get(event) ?? new Set();
    listeners.add(handler);
    this.listeners.set(event, listeners);
  }
  removeEventListener(event: string, handler: (event: unknown) => void): void {
    this.listeners.get(event)?.delete(handler);
  }
  fire(event: string, payload: unknown): void {
    for (const handler of this.listeners.get(event) ?? []) handler(payload);
  }
}

function key(code: string, target: unknown = null) {
  return { code, target, preventDefault() {} };
}

describe("action sampler", () => {
  it("cancels opposite directions and emits one jump edge", () => {
    const target = new FakeWindow();
    const sampler = createActionSampler(target as unknown as Window);
    target.fire("keydown", key("KeyA"));
    target.fire("keydown", key("ArrowRight"));
    expect(sampler.sample().axis).toBe(0);
    target.fire("keyup", key("ArrowRight"));
    expect(sampler.sample().axis).toBe(-1);
    target.fire("keydown", key("Space"));
    expect(sampler.sample()).toMatchObject({ jumpPressed: true, jumpHeld: true });
    expect(sampler.sample()).toMatchObject({ jumpPressed: false, jumpHeld: true });
    sampler.dispose();
    expect(target.listeners.get("keydown")?.size).toBe(0);
  });

  it("clears held state on blur", () => {
    const target = new FakeWindow();
    const sampler = createActionSampler(target as unknown as Window);
    target.fire("keydown", key("KeyD"));
    target.fire("blur", {});
    expect(sampler.sample()).toEqual({ axis: 0, jumpHeld: false, jumpPressed: false });
  });

  it("keeps native Space activation on a focused button but takes over Space elsewhere", () => {
    const sampler = createActionSampler(window);
    const button = document.createElement("button");
    document.body.appendChild(button);
    button.focus();

    const buttonSpace = new KeyboardEvent("keydown", {
      code: "Space",
      bubbles: true,
      cancelable: true
    });
    button.dispatchEvent(buttonSpace);
    expect(buttonSpace.defaultPrevented).toBe(false);
    expect(sampler.sample()).toMatchObject({ jumpPressed: false, jumpHeld: false });

    const bodySpace = new KeyboardEvent("keydown", {
      code: "Space",
      bubbles: true,
      cancelable: true
    });
    document.body.dispatchEvent(bodySpace);
    expect(bodySpace.defaultPrevented).toBe(true);
    expect(sampler.sample()).toMatchObject({ jumpPressed: true, jumpHeld: true });

    sampler.dispose();
    button.remove();
  });
});
