export interface RateLimitResult {
  allowed: boolean;
  retryAfterMs: number;
}

/** Deterministic token bucket used for input and room-request limits. */
export class TokenBucket {
  private tokens: number;
  private updatedAt: number;

  constructor(
    private readonly capacity: number,
    private readonly refillPerSecond: number,
    nowMs: number
  ) {
    this.tokens = capacity;
    this.updatedAt = nowMs;
  }

  consume(nowMs: number, cost = 1): RateLimitResult {
    const elapsed = Math.max(0, nowMs - this.updatedAt) / 1000;
    this.tokens = Math.min(this.capacity, this.tokens + elapsed * this.refillPerSecond);
    this.updatedAt = nowMs;
    if (this.tokens < cost) {
      return {
        allowed: false,
        retryAfterMs: Math.ceil(((cost - this.tokens) / this.refillPerSecond) * 1000)
      };
    }
    this.tokens -= cost;
    return { allowed: true, retryAfterMs: 0 };
  }
}

export class IpRateLimiter {
  private readonly buckets = new Map<string, TokenBucket>();

  constructor(
    private readonly capacity: number,
    private readonly refillPerSecond: number
  ) {}

  check(key: string, nowMs: number): RateLimitResult {
    let bucket = this.buckets.get(key);
    if (!bucket) {
      bucket = new TokenBucket(this.capacity, this.refillPerSecond, nowMs);
      this.buckets.set(key, bucket);
    }
    return bucket.consume(nowMs);
  }
}
