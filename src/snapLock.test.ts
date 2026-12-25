import { describe, expect, it } from 'vitest';
import { DEFAULT_SNAP_LOCKED, parseSnapLocked, snapEnabledForDrag } from './snapLock';

describe('snap lock preference', () => {
  it('defaults to locked when no preference has been stored', () => {
    expect(DEFAULT_SNAP_LOCKED).toBe(true);
    expect(parseSnapLocked(null)).toBe(true);
  });

  it('restores explicit locked and unlocked values', () => {
    expect(parseSnapLocked('1')).toBe(true);
    expect(parseSnapLocked('0')).toBe(false);
  });

  it('falls back to locked for unexpected stored values', () => {
    expect(parseSnapLocked('')).toBe(true);
    expect(parseSnapLocked('garbage')).toBe(true);
  });

  it('is active when locked, or temporarily via Alt while unlocked', () => {
    expect(snapEnabledForDrag(true, false)).toBe(true);
    expect(snapEnabledForDrag(true, true)).toBe(true);
    expect(snapEnabledForDrag(false, false)).toBe(false);
    expect(snapEnabledForDrag(false, true)).toBe(true);
  });
});
