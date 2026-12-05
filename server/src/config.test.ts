import { describe, expect, it } from "vitest";
import { loadServerConfig } from "./config.js";

describe("loadServerConfig", () => {
  it("uses safe local defaults", () => {
    expect(loadServerConfig({})).toEqual({
      host: "127.0.0.1",
      port: 3000,
      corsOrigins: [],
      logLevel: "info",
      trustProxy: false
    });
  });

  it("parses comma-separated origins", () => {
    expect(
      loadServerConfig({
        PORT: "3100",
        CORS_ORIGINS: "http://127.0.0.1:5173, http://localhost:5173"
      }).corsOrigins
    ).toEqual(["http://127.0.0.1:5173", "http://localhost:5173"]);
  });

  it("parses TRUST_PROXY truthy values only", () => {
    expect(loadServerConfig({ TRUST_PROXY: "1" }).trustProxy).toBe(true);
    expect(loadServerConfig({ TRUST_PROXY: "true" }).trustProxy).toBe(true);
    expect(loadServerConfig({ TRUST_PROXY: " TRUE " }).trustProxy).toBe(true);
    expect(loadServerConfig({ TRUST_PROXY: "0" }).trustProxy).toBe(false);
    expect(loadServerConfig({ TRUST_PROXY: "false" }).trustProxy).toBe(false);
    expect(loadServerConfig({ TRUST_PROXY: "yes" }).trustProxy).toBe(false);
    expect(loadServerConfig({}).trustProxy).toBe(false);
  });

  it("rejects invalid ports", () => {
    expect(() => loadServerConfig({ PORT: "0" })).toThrow(/PORT/);
    expect(() => loadServerConfig({ PORT: "not-a-port" })).toThrow(/PORT/);
    expect(() => loadServerConfig({ LOG_LEVEL: "verbose" })).toThrow(/LOG_LEVEL/);
  });
});
