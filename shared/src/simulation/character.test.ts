import { describe, expect, it } from "vitest";
import {
  CHARACTER_BODY_HEIGHT,
  CHARACTER_BODY_WIDTH,
  CHARACTER_COYOTE_TICKS,
  CHARACTER_FALL_GRAVITY_PER_TICK,
  CHARACTER_JUMP_BUFFER_TICKS,
  CHARACTER_JUMP_SPEED_PER_TICK,
  CHARACTER_MAX_FALL_SPEED_PER_TICK,
  CHARACTER_MOVE_SPEED_PER_TICK,
  CHARACTER_RISE_GRAVITY_PER_TICK,
  DEFAULT_CHARACTER_TUNING
} from "../tuning/character.js";
import {
  createCharacterState,
  stepCharacter,
  type CharacterInput,
  type CharacterState
} from "./character.js";
import type { StaticCollider } from "./collision.js";
import { toFixedPoint } from "./fixed-point.js";

const IDLE: CharacterInput = { horizontal: 0, jumpPressed: false, jumpHeld: false };
const FLOOR: StaticCollider = {
  kind: "solid",
  bounds: {
    x: toFixedPoint(-1000),
    y: toFixedPoint(200),
    width: toFixedPoint(3000),
    height: toFixedPoint(32)
  }
};

function stateAtPixels(x: number, y: number): CharacterState {
  return createCharacterState({ x: toFixedPoint(x), y: toFixedPoint(y) });
}

function groundedState(x = 0, y = 170): CharacterState {
  return {
    ...stateAtPixels(x, y),
    grounded: true,
    coyoteTicksRemaining: CHARACTER_COYOTE_TICKS
  };
}

function step(state: CharacterState, input: CharacterInput, colliders = [FLOOR]): CharacterState {
  return stepCharacter(state, input, colliders);
}

function simulateJump(holdTicks: number): { apexY: number; finalState: CharacterState } {
  let state = groundedState();
  let apexY = state.position.y;
  for (let tick = 0; tick < 120; tick += 1) {
    const input: CharacterInput = {
      horizontal: 0,
      jumpPressed: tick === 0,
      jumpHeld: tick < holdTicks
    };
    state = step(state, input);
    apexY = Math.min(apexY, state.position.y);
  }
  return { apexY, finalState: state };
}

describe("character tuning", () => {
  it("matches the requested fixed-point body and movement constants", () => {
    expect(CHARACTER_BODY_WIDTH).toBe(toFixedPoint(22));
    expect(CHARACTER_BODY_HEIGHT).toBe(toFixedPoint(30));
    expect(CHARACTER_MOVE_SPEED_PER_TICK).toBe(939);
    expect(CHARACTER_JUMP_SPEED_PER_TICK).toBe(2389);
    expect(CHARACTER_RISE_GRAVITY_PER_TICK).toBe(114);
    expect(CHARACTER_FALL_GRAVITY_PER_TICK).toBe(199);
    expect(CHARACTER_MAX_FALL_SPEED_PER_TICK).toBe(3072);
    expect(CHARACTER_COYOTE_TICKS).toBe(6);
    expect(CHARACTER_JUMP_BUFFER_TICKS).toBe(7);
    expect(DEFAULT_CHARACTER_TUNING.jumpCutNumerator).toBe(1);
    expect(DEFAULT_CHARACTER_TUNING.jumpCutDenominator).toBe(2);
  });
});

describe("stepCharacter", () => {
  it("remains grounded at rest and applies horizontal input deterministically", () => {
    const resting = step(groundedState(), IDLE);
    expect(resting.position.y).toBe(toFixedPoint(170));
    expect(resting.velocity).toEqual({ x: 0, y: 0 });
    expect(resting.grounded).toBe(true);

    const moving = step(resting, { horizontal: 1, jumpPressed: false, jumpHeld: false });
    expect(moving.position.x).toBe(CHARACTER_MOVE_SPEED_PER_TICK);
    expect(moving.velocity.x).toBe(CHARACTER_MOVE_SPEED_PER_TICK);
  });

  it("does not jump when jumpHeld is true without a jumpPressed edge", () => {
    const result = step(groundedState(), { horizontal: 0, jumpPressed: false, jumpHeld: true });
    expect(result.velocity.y).toBe(0);
    expect(result.grounded).toBe(true);
  });

  it("produces a lower tap jump than a held jump", () => {
    const tapped = simulateJump(1);
    const held = simulateJump(120);

    expect(tapped.apexY).toBeLessThan(toFixedPoint(170));
    expect(held.apexY).toBeLessThan(tapped.apexY - toFixedPoint(40));
    expect(tapped.finalState.grounded).toBe(true);
    expect(held.finalState.grounded).toBe(true);
  });

  it("releasing jump after several ticks cuts only the remaining upward velocity", () => {
    const tapped = simulateJump(1);
    const earlyRelease = simulateJump(5);
    const held = simulateJump(120);

    expect(earlyRelease.apexY).toBeLessThan(tapped.apexY);
    expect(earlyRelease.apexY).toBeGreaterThan(held.apexY);
  });

  it("allows a coyote jump on the sixth airborne tick but not the seventh", () => {
    const ledge: StaticCollider = {
      kind: "solid",
      bounds: {
        x: toFixedPoint(-1000),
        y: toFixedPoint(200),
        width: toFixedPoint(1001),
        height: toFixedPoint(32)
      }
    };
    const walkedOff = step(
      groundedState(),
      { horizontal: 1, jumpPressed: false, jumpHeld: false },
      [ledge]
    );
    expect(walkedOff.grounded).toBe(false);
    expect(walkedOff.coyoteTicksRemaining).toBe(6);

    let sixth = walkedOff;
    for (let tick = 0; tick < 5; tick += 1) {
      sixth = step(sixth, IDLE, []);
    }
    expect(sixth.coyoteTicksRemaining).toBe(1);
    sixth = step(sixth, { horizontal: 0, jumpPressed: true, jumpHeld: true }, []);
    expect(sixth.velocity.y).toBeLessThan(0);
    expect(sixth.coyoteTicksRemaining).toBe(0);
    expect(sixth.jumpBufferTicksRemaining).toBe(0);

    let seventh = walkedOff;
    for (let tick = 0; tick < 6; tick += 1) {
      seventh = step(seventh, IDLE, []);
    }
    expect(seventh.coyoteTicksRemaining).toBe(0);
    seventh = step(seventh, { horizontal: 0, jumpPressed: true, jumpHeld: true }, []);
    expect(seventh.velocity.y).toBeGreaterThan(0);
  });

  it("consumes coyote time so a second press cannot double-jump", () => {
    const ledge: StaticCollider = {
      kind: "solid",
      bounds: {
        x: toFixedPoint(-1000),
        y: toFixedPoint(200),
        width: toFixedPoint(1001),
        height: toFixedPoint(32)
      }
    };
    const walkedOff = step(
      groundedState(),
      { horizontal: 1, jumpPressed: false, jumpHeld: false },
      [ledge]
    );
    const firstJump = step(walkedOff, { horizontal: 0, jumpPressed: true, jumpHeld: true }, []);
    const secondPress = step(firstJump, { horizontal: 0, jumpPressed: true, jumpHeld: true }, []);

    expect(secondPress.velocity.y).toBeGreaterThan(firstJump.velocity.y);
    expect(secondPress.coyoteTicksRemaining).toBe(0);
  });

  it("buffers a jump pressed one tick before landing", () => {
    const airborne = { ...stateAtPixels(0, 170), coyoteTicksRemaining: 0 };
    const landedWithBuffer = step(airborne, {
      horizontal: 0,
      jumpPressed: true,
      jumpHeld: true
    });
    expect(landedWithBuffer.grounded).toBe(true);
    expect(landedWithBuffer.jumpBufferTicksRemaining).toBe(6);

    const jumped = step(landedWithBuffer, IDLE);
    expect(jumped.velocity.y).toBeLessThan(0);
    expect(jumped.grounded).toBe(false);
  });

  it("expires a buffered jump after seven ticks", () => {
    let state = step(
      { ...stateAtPixels(0, 0), coyoteTicksRemaining: 0 },
      { horizontal: 0, jumpPressed: true, jumpHeld: true }
    );
    for (let tick = 0; tick < 7; tick += 1) {
      state = step(state, IDLE);
    }
    expect(state.jumpBufferTicksRemaining).toBe(0);
    expect(state.grounded).toBe(false);

    for (let tick = 0; tick < 60; tick += 1) {
      state = step(state, IDLE);
      expect(state.velocity.y).toBeGreaterThanOrEqual(0);
    }
    expect(state.grounded).toBe(true);
  });

  it("passes upward through a one-way platform and lands on top later", () => {
    const platform: StaticCollider = {
      kind: "oneWay",
      bounds: {
        x: toFixedPoint(-100),
        y: toFixedPoint(200),
        width: toFixedPoint(300),
        height: toFixedPoint(4)
      }
    };
    let state = groundedState();
    let crossedAbove = false;
    for (let tick = 0; tick < 120; tick += 1) {
      state = step(state, { horizontal: 0, jumpPressed: tick === 0, jumpHeld: tick < 30 }, [
        platform
      ]);
      if (state.position.y + CHARACTER_BODY_HEIGHT < toFixedPoint(200)) {
        crossedAbove = true;
      }
    }

    expect(crossedAbove).toBe(true);
    expect(state.grounded).toBe(true);
    expect(state.position.y).toBe(toFixedPoint(170));
  });

  it("does not tunnel through a thin floor at maximum fall speed", () => {
    const thinFloor: StaticCollider = {
      kind: "solid",
      bounds: {
        x: toFixedPoint(-100),
        y: toFixedPoint(200),
        width: toFixedPoint(300),
        height: toFixedPoint(1)
      }
    };
    const state: CharacterState = {
      ...stateAtPixels(0, 159),
      velocity: { x: 0, y: CHARACTER_MAX_FALL_SPEED_PER_TICK }
    };
    const result = step(state, IDLE, [thinFloor]);

    expect(result.grounded).toBe(true);
    expect(result.position.y).toBe(toFixedPoint(170));
    expect(result.velocity.y).toBe(0);
  });

  it("is deterministic and does not mutate state, input, colliders, or tuning", () => {
    const initial = groundedState();
    const initialState = structuredClone(initial);
    const inputs: CharacterInput[] = [];
    for (let tick = 0; tick < 180; tick += 1) {
      const phase = tick % 30;
      inputs.push({
        horizontal: phase < 10 ? 1 : phase < 20 ? -1 : 0,
        jumpPressed: phase === 0 || phase === 12,
        jumpHeld: phase < 8
      });
    }

    const run = (): CharacterState[] => {
      const states: CharacterState[] = [];
      let state = initial;
      for (const input of inputs) {
        state = step(state, input);
        states.push(state);
      }
      return states;
    };

    const first = run();
    const second = run();
    expect(first).toEqual(second);
    expect(initial).toEqual(initialState);
    expect(Object.isFrozen(DEFAULT_CHARACTER_TUNING)).toBe(true);
  });
});
