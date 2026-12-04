import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_CATCH_UP_TICKS, TICK_MS } from "@forest-ice-fire/shared";
import { FixedStepScheduler, type SchedulerClock } from "./scheduler.js";

function makeScheduler(initialNow = 0) {
  let now = initialNow;
  const clock: SchedulerClock = { now: () => now };
  const step = vi.fn();
  const scheduler = new FixedStepScheduler(step, clock);
  scheduler.start();
  scheduler.stop();
  return {
    clock,
    scheduler,
    step,
    advanceBy(ms: number) {
      now += ms;
      scheduler.advance();
    }
  };
}

describe("FixedStepScheduler", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("accumulates fractional ticks and runs a step only after a full tick", () => {
    const { advanceBy, step } = makeScheduler();

    advanceBy(TICK_MS / 2);
    expect(step).not.toHaveBeenCalled();

    advanceBy(TICK_MS / 2);
    expect(step).toHaveBeenCalledTimes(1);

    advanceBy(TICK_MS / 2);
    expect(step).toHaveBeenCalledTimes(1);
  });

  it("runs every elapsed full tick while retaining the partial tick", () => {
    const { advanceBy, step } = makeScheduler();

    advanceBy(TICK_MS * 3 + TICK_MS / 2);
    expect(step).toHaveBeenCalledTimes(3);

    advanceBy(TICK_MS / 2);
    expect(step).toHaveBeenCalledTimes(4);
  });

  it("ignores a backward clock jump without losing subsequent elapsed time", () => {
    const { advanceBy, step } = makeScheduler(1000);

    advanceBy(-100);
    expect(step).not.toHaveBeenCalled();

    advanceBy(TICK_MS - 1);
    expect(step).not.toHaveBeenCalled();

    advanceBy(2);
    expect(step).toHaveBeenCalledTimes(1);
  });

  it("caps catch-up at MAX_CATCH_UP_TICKS and drops the excess backlog", () => {
    const { advanceBy, step } = makeScheduler();

    advanceBy(TICK_MS * (MAX_CATCH_UP_TICKS + 3) + TICK_MS / 2);
    expect(step).toHaveBeenCalledTimes(MAX_CATCH_UP_TICKS);

    advanceBy(TICK_MS / 2);
    expect(step).toHaveBeenCalledTimes(MAX_CATCH_UP_TICKS);

    advanceBy(TICK_MS / 2);
    expect(step).toHaveBeenCalledTimes(MAX_CATCH_UP_TICKS + 1);
  });

  it("drops residual time when elapsed time is exactly at the catch-up cap", () => {
    const { advanceBy, step } = makeScheduler();

    advanceBy(TICK_MS * MAX_CATCH_UP_TICKS + 1);
    expect(step).toHaveBeenCalledTimes(MAX_CATCH_UP_TICKS);

    advanceBy(TICK_MS - 1);
    expect(step).toHaveBeenCalledTimes(MAX_CATCH_UP_TICKS);

    advanceBy(1);
    expect(step).toHaveBeenCalledTimes(MAX_CATCH_UP_TICKS + 1);
  });

  it("starts only one timer and ignores repeated starts", () => {
    let now = 0;
    const clock: SchedulerClock = { now: () => now };
    const step = vi.fn();
    const scheduler = new FixedStepScheduler(step, clock);

    scheduler.start();
    vi.advanceTimersByTime(TICK_MS / 2);
    scheduler.start();
    now += TICK_MS;
    vi.advanceTimersByTime(TICK_MS);

    expect(step).toHaveBeenCalledTimes(1);

    now += TICK_MS;
    vi.advanceTimersByTime(TICK_MS);
    expect(step).toHaveBeenCalledTimes(2);
  });

  it("stops idempotently and resets timing when restarted", () => {
    let now = 0;
    const clock: SchedulerClock = { now: () => now };
    const step = vi.fn();
    const scheduler = new FixedStepScheduler(step, clock);

    scheduler.stop();
    scheduler.start();
    now += TICK_MS;
    vi.advanceTimersByTime(TICK_MS);
    expect(step).toHaveBeenCalledTimes(1);

    scheduler.stop();
    scheduler.stop();
    now += TICK_MS * 10;
    vi.advanceTimersByTime(TICK_MS * 10);
    expect(step).toHaveBeenCalledTimes(1);

    scheduler.start();
    now += TICK_MS - 1;
    vi.advanceTimersByTime(TICK_MS);
    expect(step).toHaveBeenCalledTimes(1);
    now += 2;
    vi.advanceTimersByTime(TICK_MS);
    expect(step).toHaveBeenCalledTimes(2);
  });
});
