import { describe, expect, it } from 'vitest';
import { DEFAULT_SNAP_LOCKED, snapEnabledForDrag } from './snapLock';

describe('snap lock behavior', () => {
  it('defaults to locked so drags snap without holding Alt', () => {
    expect(DEFAULT_SNAP_LOCKED).toBe(true);
  });

  it('keeps snapping active while locked regardless of Alt', () => {
    expect(snapEnabledForDrag(true, false)).toBe(true);
    expect(snapEnabledForDrag(true, true)).toBe(true);
  });

  it('lets unlocked drags move freely without Alt', () => {
    expect(snapEnabledForDrag(false, false)).toBe(false);
  });

  it('re-enables snapping temporarily with Alt while unlocked', () => {
    expect(snapEnabledForDrag(false, true)).toBe(true);
  });
});
