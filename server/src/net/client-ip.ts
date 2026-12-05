/** Maximum accepted length of a forwarded IP; longer values are treated as absent. */
export const MAX_CLIENT_IP_LENGTH = 64;

type HeaderValue = string | string[] | undefined;

/** Accepts Node's `IncomingHttpHeaders` as well as plain test objects. */
export type ClientIpHeaders = Record<string, HeaderValue>;

/**
 * Resolve the rate-limit identity for a connection.
 *
 * Behind Nginx the socket address is the proxy, so every client shares one
 * bucket. When `trustProxy` is enabled, the first `x-forwarded-for` entry is
 * used instead. Invalid or oversized values fall back to the socket address so
 * a hostile header cannot poison the bucket key.
 */
export function resolveClientIp(
  trustProxy: boolean,
  headers: ClientIpHeaders,
  remoteAddress: string | undefined
): string {
  const fallback = remoteAddress ?? "unknown";
  if (!trustProxy) return fallback;

  const header = headers["x-forwarded-for"];
  const raw = Array.isArray(header) ? header[0] : header;
  const candidate = raw?.split(",")[0]?.trim() ?? "";
  if (candidate.length === 0 || candidate.length > MAX_CLIENT_IP_LENGTH) return fallback;
  return candidate;
}
