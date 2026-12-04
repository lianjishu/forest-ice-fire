/**
 * Structured, correlation-friendly logging for the network boundary.
 *
 * Log records are plain objects so they merge cleanly with the Fastify (pino)
 * logger. Secrets and payloads are never attached: `reconnectToken` is omitted
 * by construction because callers only pass an allowlisted `NetworkLogFields`.
 */
export type NetworkLogLevel = "info" | "warn" | "error";

export interface NetworkLogFields {
  roomId?: string | undefined;
  runId?: string | null | undefined;
  playerId?: string | undefined;
  eventSeq?: number | undefined;
  event?: string | undefined;
  ip?: string | undefined;
  /** Extra short, non-sensitive context such as a rejection reason. */
  reason?: string | undefined;
}

export interface NetworkLogger {
  log(level: NetworkLogLevel, message: string, fields: NetworkLogFields): void;
}

/** Minimal pino/Fastify-compatible surface; keeps the dependency optional. */
export interface StructuredSink {
  info(fields: object, message?: string): void;
  warn(fields: object, message?: string): void;
  error(fields: object, message?: string): void;
}

/**
 * Runtime allowlist of loggable keys. Enforcing it here (not only in the type)
 * means an accidental payload spread such as `{ ...request.payload }` cannot
 * leak `reconnectToken` or any other secret into a log line.
 */
const LOGGABLE_KEYS = new Set<keyof NetworkLogFields>([
  "roomId",
  "runId",
  "playerId",
  "eventSeq",
  "event",
  "ip",
  "reason"
]);

/**
 * Keep only allowlisted, defined fields so log lines stay compact and stable.
 */
export function compactFields(fields: NetworkLogFields): Record<string, unknown> {
  const record: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined && LOGGABLE_KEYS.has(key as keyof NetworkLogFields)) {
      record[key] = value;
    }
  }
  return record;
}

export function createLogger(sink: StructuredSink): NetworkLogger {
  return {
    log(level, message, fields) {
      sink[level](compactFields(fields), message);
    }
  };
}

/** Silent default used by unit tests and callers that opt out of logging. */
export const noopLogger: NetworkLogger = {
  log() {
    // intentionally empty
  }
};
