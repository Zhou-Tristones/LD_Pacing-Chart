export const DEFAULT_SNAP_LOCKED = true;

/** While unlocked, holding Alt temporarily turns snapping (magnet + grid) back on. */
export function snapEnabledForDrag(snapLocked: boolean, altKey: boolean): boolean {
  return snapLocked || altKey;
}
