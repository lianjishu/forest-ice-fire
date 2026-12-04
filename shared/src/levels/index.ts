import { FIRE_LEVEL, FOREST_LEVEL, ICE_CAVE_LEVEL } from "./data.js";
import { computeLevelHash, validateLevel } from "./validation.js";
import type { Level } from "./schema.js";

export const LEVELS = [FOREST_LEVEL, ICE_CAVE_LEVEL, FIRE_LEVEL] as const;
export type LevelId = (typeof LEVELS)[number]["id"];

export interface ValidatedLevel {
  level: Level;
  hash: string;
}

function validateAndHash(level: Level): ValidatedLevel {
  const issues = validateLevel(level);
  if (issues.length > 0) {
    const details = issues
      .map(
        (issue) => `${issue.code}${issue.objectId ? `[${issue.objectId}]` : ""}: ${issue.message}`
      )
      .join("; ");
    throw new Error(`Invalid level ${level.id}: ${details}`);
  }
  return { level, hash: computeLevelHash(level) };
}

export const VALIDATED_LEVELS: readonly ValidatedLevel[] = LEVELS.map(validateAndHash);

const levelById = new Map<string, ValidatedLevel>(
  VALIDATED_LEVELS.map((entry) => [entry.level.id, entry])
);

export function getLevel(levelId: string): ValidatedLevel {
  const entry = levelById.get(levelId);
  if (!entry) throw new Error(`Unknown level: ${levelId}`);
  return entry;
}
