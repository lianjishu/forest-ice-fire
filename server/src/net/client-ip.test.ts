import { describe, expect, it } from "vitest";
import { MAX_CLIENT_IP_LENGTH, resolveClientIp } from "./client-ip.js";

describe("resolveClientIp", () => {
  it("uses the socket address when the proxy is not trusted", () => {
    expect(resolveClientIp(false, { "x-forwarded-for": "203.0.113.7" }, "10.0.0.5")).toBe(
      "10.0.0.5"
    );
  });

  it("takes the first forwarded entry, trimmed, when the proxy is trusted", () => {
    expect(
      resolveClientIp(true, { "x-forwarded-for": " 203.0.113.7 , 10.0.0.5, 10.0.0.6" }, "10.0.0.1")
    ).toBe("203.0.113.7");
  });

  it("accepts the first value when Node presents a repeated header array", () => {
    expect(
      resolveClientIp(true, { "x-forwarded-for": ["198.51.100.9", "10.0.0.2"] }, "10.0.0.1")
    ).toBe("198.51.100.9");
  });

  it("falls back to the socket address when the header is absent or blank", () => {
    expect(resolveClientIp(true, {}, "10.0.0.1")).toBe("10.0.0.1");
    expect(resolveClientIp(true, { "x-forwarded-for": "" }, "10.0.0.1")).toBe("10.0.0.1");
    expect(resolveClientIp(true, { "x-forwarded-for": "   , 10.0.0.2" }, "10.0.0.1")).toBe(
      "10.0.0.1"
    );
  });

  it("caps forwarded entries to the maximum length", () => {
    const atLimit = "a".repeat(MAX_CLIENT_IP_LENGTH);
    expect(resolveClientIp(true, { "x-forwarded-for": atLimit }, "10.0.0.1")).toBe(atLimit);
    expect(resolveClientIp(true, { "x-forwarded-for": "a".repeat(65) }, "10.0.0.1")).toBe(
      "10.0.0.1"
    );
  });

  it("uses an explicit unknown fallback when no remote address exists", () => {
    expect(resolveClientIp(false, {}, undefined)).toBe("unknown");
    expect(resolveClientIp(true, { "x-forwarded-for": "" }, undefined)).toBe("unknown");
  });
});
