export const SNAP_LOCK_KEY = 'pacing-chart:v1:snap-lock';
export const DEFAULT_SNAP_LOCKED = true;

/** Editor-only preference: a missing value defaults to locked, matching the old always-snap behavior. */
export function parseSnapLocked(raw: string | null): boolean {
  if (raw === null) return DEFAULT_SNAP_LOCKED;
  return raw !== '0';
}

/** While unlocked, holding Alt temporarily turns snapping (magnet + grid) back on. */
export function snapEnabledForDrag(snapLocked: boolean, altKey: boolean): boolean {
  return snapLocked || altKey;
}

export function loadSnapLocked(): boolean {
  try {
    return parseSnapLocked(window.localStorage.getItem(SNAP_LOCK_KEY));
  } catch {
    return DEFAULT_SNAP_LOCKED;
  }
}

export function persistSnapLocked(locked: boolean): void {
  try {
    window.localStorage.setItem(SNAP_LOCK_KEY, locked ? '1' : '0');
  } catch {
    // Storage can be unavailable in privacy modes; the editor keeps working with the default.
  }
}
