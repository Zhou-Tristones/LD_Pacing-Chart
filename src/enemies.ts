/** Maximum length of an enemy label, shared by the preset library and the input field. */
export const ENEMY_NAME_MAX_LENGTH = 24;

/** Maximum length of a preset enemy's reusable design note. */
export const ENEMY_NOTE_MAX_LENGTH = 500;

/** Presets offered before any custom enemy has been collected into the library. */
export const DEFAULT_ENEMY_PRESETS: readonly string[] = ['MELEE', 'RANGE', 'MID-BOSS', 'SNIPER', 'BOSS'];

/** Case-insensitive lookup of an enemy label in a preset list. */
export function findEnemyPresetIndex(presets: readonly string[], name: string): number {
  const key = name.trim().toLowerCase();
  if (!key) return -1;
  return presets.findIndex((preset) => preset.toLowerCase() === key);
}
