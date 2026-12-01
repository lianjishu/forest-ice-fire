import type { Level } from "./schema.js";

export function hasAllElementGems(
  level: Level,
  element: Level["gems"][number]["element"],
  collectedGemIds: Iterable<string>
): boolean {
  const collected = new Set(collectedGemIds);
  return level.gems.filter((gem) => gem.element === element).every((gem) => collected.has(gem.id));
}
