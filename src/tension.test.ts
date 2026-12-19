import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TENSION_LABEL,
  TENSION_LABEL_MAX_LENGTH,
  TENSION_LABEL_PRESETS,
  TENSION_MAX,
  formatTensionValue,
  normalizeTensionLabel,
  roundTensionValue,
} from './tension';

describe('emotion metric presets', () => {
  it('offers distinct game-type presets with valid labels and readable endpoints', () => {
    expect(TENSION_LABEL_PRESETS.length).toBeGreaterThanOrEqual(6);
    expect(TENSION_LABEL_PRESETS.map((preset) => preset.label)).toEqual(
      expect.arrayContaining(['紧张度', '惊吓度', '兴奋度']),
    );
    expect(new Set(TENSION_LABEL_PRESETS.map((preset) => preset.id)).size).toBe(TENSION_LABEL_PRESETS.length);
    expect(new Set(TENSION_LABEL_PRESETS.map((preset) => preset.label)).size).toBe(TENSION_LABEL_PRESETS.length);

    for (const preset of TENSION_LABEL_PRESETS) {
      expect(preset.id).toMatch(/^[a-z-]+$/);
      expect(preset.gameType.trim()).not.toBe('');
      expect(Array.from(preset.label).length).toBeGreaterThan(0);
      expect(Array.from(preset.label).length).toBeLessThanOrEqual(TENSION_LABEL_MAX_LENGTH);
      expect(preset.low.trim()).not.toBe('');
      expect(preset.high.trim()).not.toBe('');
      expect(preset.low).not.toBe(preset.high);
    }
  });

  it('includes the default label among the presets', () => {
    expect(TENSION_LABEL_PRESETS.some((preset) => preset.label === DEFAULT_TENSION_LABEL)).toBe(true);
  });
});

describe('emotion metric label helpers', () => {
  it('trims, collapses whitespace, falls back to the default and truncates by code point', () => {
    expect(normalizeTensionLabel('  惊吓   度  ')).toBe('惊吓 度');
    expect(normalizeTensionLabel('')).toBe(DEFAULT_TENSION_LABEL);
    expect(normalizeTensionLabel('   ')).toBe(DEFAULT_TENSION_LABEL);
    expect(Array.from(normalizeTensionLabel('一'.repeat(80)))).toHaveLength(TENSION_LABEL_MAX_LENGTH);
  });

  it('rounds and clamps values on the 0–10 scale via the model', () => {
    expect(TENSION_MAX).toBe(10);
    expect(roundTensionValue(7.55)).toBe(7.6);
    expect(roundTensionValue(9.96)).toBe(10);
    expect(roundTensionValue(3.04)).toBe(3);
    expect(formatTensionValue(5)).toBe('5');
    expect(formatTensionValue(5.5)).toBe('5.5');
    expect(formatTensionValue(10)).toBe('10');
  });
});
