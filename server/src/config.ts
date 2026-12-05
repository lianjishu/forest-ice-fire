export interface ServerConfig {
  host: string;
  port: number;
  corsOrigins: string[];
  logLevel: "silent" | "error" | "warn" | "info" | "debug" | "trace" | "fatal";
  /**
   * When true, rate limits and logs key off the first `x-forwarded-for` entry
   * instead of the direct socket address. Enable only behind a trusted proxy.
   */
  trustProxy: boolean;
}

function parseCsv(value: string | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
}

const logLevels = new Set<ServerConfig["logLevel"]>([
  "silent",
  "error",
  "warn",
  "info",
  "debug",
  "trace",
  "fatal"
]);

export function loadServerConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const port = Number(env.PORT ?? 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error("PORT must be an integer between 1 and 65535");
  }

  const logLevel = (env.LOG_LEVEL as ServerConfig["logLevel"] | undefined) ?? "info";
  if (!logLevels.has(logLevel)) {
    throw new Error(`Unsupported LOG_LEVEL: ${logLevel}`);
  }

  return {
    host: env.HOST ?? "127.0.0.1",
    port,
    corsOrigins: parseCsv(env.CORS_ORIGINS),
    logLevel,
    trustProxy: parseBoolean(env.TRUST_PROXY)
  };
}

function parseBoolean(value: string | undefined): boolean {
  const normalized = value?.trim().toLowerCase();
  return normalized === "1" || normalized === "true";
}
