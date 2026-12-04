import { describe, expect, it } from "vitest";
import { IpRateLimiter, TokenBucket } from "./rate-limit.js";

describe("TokenBucket", () => {
  it("starts full and allows requests until capacity is exhausted", () => {
    const bucket = new TokenBucket(2, 1, 1000);

    expect(bucket.consume(1000)).toEqual({ allowed: true, retryAfterMs: 0 });
    expect(bucket.consume(1000)).toEqual({ allowed: true, retryAfterMs: 0 });
    expect(bucket.consume(1000)).toEqual({ allowed: false, retryAfterMs: 1000 });
  });

  it("refills gradually and returns a retry delay rounded up to milliseconds", () => {
    const bucket = new TokenBucket(1, 2, 0);

    expect(bucket.consume(0).allowed).toBe(true);
    expect(bucket.consume(249)).toEqual({ allowed: false, retryAfterMs: 251 });
    expect(bucket.consume(250)).toEqual({ allowed: false, retryAfterMs: 250 });
    expect(bucket.consume(251)).toEqual({ allowed: false, retryAfterMs: 249 });
    expect(bucket.consume(500)).toEqual({ allowed: true, retryAfterMs: 0 });
    expect(bucket.consume(500)).toEqual({ allowed: false, retryAfterMs: 500 });
    expect(bucket.consume(1000)).toEqual({ allowed: true, retryAfterMs: 0 });
  });

  it("never refills beyond capacity", () => {
    const bucket = new TokenBucket(2, 1, 0);

    bucket.consume(0, 2);
    expect(bucket.consume(10_000, 2)).toEqual({ allowed: true, retryAfterMs: 0 });
    expect(bucket.consume(10_000)).toEqual({ allowed: false, retryAfterMs: 1000 });
  });

  it("supports custom costs and reports the wait for the full cost", () => {
    const bucket = new TokenBucket(5, 1, 0);

    expect(bucket.consume(0, 4)).toEqual({ allowed: true, retryAfterMs: 0 });
    expect(bucket.consume(0, 2)).toEqual({ allowed: false, retryAfterMs: 1000 });
    expect(bucket.consume(999, 2)).toEqual({ allowed: false, retryAfterMs: 1 });
    expect(bucket.consume(1000, 2)).toEqual({ allowed: true, retryAfterMs: 0 });
  });

  it("does not add tokens when the clock moves backward", () => {
    const bucket = new TokenBucket(1, 1, 1000);

    expect(bucket.consume(1000).allowed).toBe(true);
    expect(bucket.consume(900)).toEqual({ allowed: false, retryAfterMs: 1000 });
    expect(bucket.consume(1000)).toEqual({ allowed: false, retryAfterMs: 900 });
    expect(bucket.consume(1900)).toEqual({ allowed: true, retryAfterMs: 0 });
  });
});

describe("IpRateLimiter", () => {
  it("keeps token balances and refill timestamps isolated per key", () => {
    const limiter = new IpRateLimiter(1, 1);

    expect(limiter.check("client-a", 0)).toEqual({ allowed: true, retryAfterMs: 0 });
    expect(limiter.check("client-a", 0)).toEqual({ allowed: false, retryAfterMs: 1000 });
    expect(limiter.check("client-b", 0)).toEqual({ allowed: true, retryAfterMs: 0 });
    expect(limiter.check("client-b", 0)).toEqual({ allowed: false, retryAfterMs: 1000 });

    expect(limiter.check("client-a", 500)).toEqual({ allowed: false, retryAfterMs: 500 });
    expect(limiter.check("client-b", 1000)).toEqual({ allowed: true, retryAfterMs: 0 });
    expect(limiter.check("client-a", 1000)).toEqual({ allowed: true, retryAfterMs: 0 });
  });
});
