import { describe, expect, it } from 'vitest';
import { isTheme, nextTheme, resolveTheme, THEME_STORAGE_KEY } from './theme';

describe('theme preference', () => {
  it('uses a valid saved preference over the system setting', () => {
    expect(resolveTheme('dark', false)).toBe('dark');
    expect(resolveTheme('light', true)).toBe('light');
  });

  it('falls back to the system preference when nothing valid is saved', () => {
    expect(resolveTheme(null, true)).toBe('dark');
    expect(resolveTheme(null, false)).toBe('light');
    expect(resolveTheme('sepia', true)).toBe('dark');
    expect(resolveTheme(undefined, false)).toBe('light');
  });

  it('only accepts light and dark themes', () => {
    expect(isTheme('light')).toBe(true);
    expect(isTheme('dark')).toBe(true);
    expect(isTheme('system')).toBe(false);
    expect(isTheme(null)).toBe(false);
  });

  it('toggles between the two themes', () => {
    expect(nextTheme('light')).toBe('dark');
    expect(nextTheme('dark')).toBe('light');
  });

  it('keeps the stored preference under a stable key', () => {
    expect(THEME_STORAGE_KEY).toBe('pacing-chart:theme');
  });
});
