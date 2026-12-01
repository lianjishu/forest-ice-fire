import { MAX_CATCH_UP_TICKS, TICK_MS } from "@forest-ice-fire/shared";

export interface SchedulerClock {
  now(): number;
}

/** Single global fixed-step scheduler. Slow callbacks drop excess time instead of spiralling. */
export class FixedStepScheduler {
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastTime = 0;
  private accumulator = 0;

  constructor(
    private readonly step: () => void,
    private readonly clock: SchedulerClock = { now: () => performance.now() }
  ) {}

  start(): void {
    if (this.timer) return;
    this.lastTime = this.clock.now();
    this.accumulator = 0;
    this.timer = setInterval(() => this.advance(), TICK_MS);
  }

  advance(): void {
    const now = this.clock.now();
    this.accumulator += Math.max(0, now - this.lastTime);
    this.lastTime = now;
    let steps = 0;
    while (this.accumulator >= TICK_MS && steps < MAX_CATCH_UP_TICKS) {
      this.step();
      this.accumulator -= TICK_MS;
      steps += 1;
    }
    if (steps === MAX_CATCH_UP_TICKS) this.accumulator = 0;
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
