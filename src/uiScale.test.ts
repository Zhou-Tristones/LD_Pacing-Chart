import { describe, expect, it } from 'vitest';
import {
  DEFAULT_UI_SCALE,
  UI_SCALE_OPTIONS,
  UI_SCALE_STORAGE_KEY,
  nextUiScale,
  normalizeUiScale,
} from './uiScale';

describe('UI scale preference', () => {
  it('accepts only the discrete presets and falls back to 100', () => {
    expect(UI_SCALE_OPTIONS).toEqual([80, 90, 100, 110, 125, 150]);
    expect(DEFAULT_UI_SCALE).toBe(100);
    expect(normalizeUiScale(80)).toBe(80);
    expect(normalizeUiScale('125')).toBe(125);
    expect(normalizeUiScale(150)).toBe(150);
    expect(normalizeUiScale(75)).toBe(100);
    expect(normalizeUiScale(200)).toBe(100);
    expect(normalizeUiScale('large')).toBe(100);
    expect(normalizeUiScale(null)).toBe(100);
  });

  it('steps through adjacent presets and clamps at both ends', () => {
    expect(nextUiScale(100, 1)).toBe(110);
    expect(nextUiScale(110, 1)).toBe(125);
    expect(nextUiScale(125, 1)).toBe(150);
    expect(nextUiScale(150, 1)).toBe(150);
    expect(nextUiScale(100, -1)).toBe(90);
    expect(nextUiScale(90, -1)).toBe(80);
    expect(nextUiScale(80, -1)).toBe(80);
  });

  it('keeps the stored preference under a stable key', () => {
    expect(UI_SCALE_STORAGE_KEY).toBe('pacing-chart:ui-scale');
  });
});
