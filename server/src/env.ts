import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

/**
 * Repository-root `.env` path. The server package runs with its own directory as
 * the working directory, so the root file needs an explicit location.
 */
const repoRootEnvPath = fileURLToPath(new URL("../../.env", import.meta.url));

/**
 * Load the repository-root `.env` into `process.env`.
 *
 * `process.loadEnvFile` never overrides variables that are already set, so real
 * environment variables (CI, systemd, Docker) keep precedence over the file.
 */
export function loadRepoEnv(): void {
  if (!existsSync(repoRootEnvPath)) return;
  process.loadEnvFile(repoRootEnvPath);
}
